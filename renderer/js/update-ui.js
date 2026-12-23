import { $ } from "./dom.js";

const INSTALL_LABEL = "Install and relaunch";

// Sidebar notice for a newer release. The native side checks GitHub shortly
// after launch and every few hours, then reports here; nothing appears until
// an update exists.
export function installUpdateNotice({ toast } = {}) {
  const shell = window.zenShell;
  const card = $("updateCard");
  const button = $("btnInstallUpdate");
  if (!shell?.getUpdate || !card || !button) return;

  const show = (info) => {
    card.hidden = !info?.version;
    if (card.hidden) return;
    $("updateVersion").textContent = `Version ${info.version} is available`;
    card.title = info.notes || "";
  };

  shell.getUpdate().then(show).catch(() => {});
  shell.onUpdate(show);

  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Installing…";
    try {
      // Relaunches into the new version on success.
      await shell.installUpdate();
    } catch (error) {
      toast?.(error?.message || String(error), "error");
      button.disabled = false;
      button.textContent = INSTALL_LABEL;
    }
  });
}
