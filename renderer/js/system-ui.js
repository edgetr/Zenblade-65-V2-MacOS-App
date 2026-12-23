import {
  CONTROL_KEYS,
  KEY_ROW_NAMES,
  SYSTEM_ACTIONS,
  SYSTEM_ACTION_BY_ID,
  buildIndicatorOverlay,
  buildKeyActionPlan,
  createIndicatorPreset,
  hostShortcutMappings,
  keyActionTriggerLabel,
} from "./system-data.js";
import { CODE_TO_MATRIX_INDEX, ROWS, keyName } from "./layout.js";
import { $, removeButton } from "./dom.js";

const option = (value, label) => {
  const node = document.createElement("option");
  node.value = String(value);
  node.textContent = label;
  return node;
};

const keyLabel = (code) =>
  CONTROL_KEYS.find((key) => key.code === code)?.label || code;
const shortcutLabel = (accelerator) =>
  accelerator
    .replace("Command+", "⌘")
    .replace("Control+", "⌃")
    .replace("Alt+", "⌥")
    .replace("Shift+", "⇧");
const statusTarget = (rule) =>
  rule.targetType === "row"
    ? KEY_ROW_NAMES[rule.row]
    : keyName(rule.keyCode);

export function createSystemUi({
  kb,
  model,
  state,
  gate,
  board,
  toast,
  onDesktopChange,
}) {
  let context = {
    audio: { devices: [], micMuted: false, canMuteInput: false },
    processes: {},
  };
  let contextTimer = 0;
  let contextGeneration = 0;
  let overlayStamp = "";
  let actionEditorReturn = null;
  let indicatorEditorReturn = null;
  let editingIndicatorId = null;
  let shortcutStamp = "";
  let shortcutFailures = [];
  let mappingError = "";
  let renderedProfile = state.profile;

  const systemDraft = () => structuredClone(state.system);
  // Process scans fork /bin/ps, so only ask for rules that can light keys.
  const processDetectors = () =>
    state.system.indicators.enabled
      ? state.system.indicators.rules
        .filter((rule) => rule.enabled && rule.source === "process" && rule.match)
        .map((rule) => ({ id: rule.id, match: rule.match }))
      : [];
  // Audio and process status only feed on-screen views: the
  // microphone state and device lists on System, and the status map painted on the in-app boards.
  // Stop polling while the window is hidden or nothing shows them.
  const contextNeeded = () =>
    document.visibilityState === "visible" &&
    (state.system.indicators.enabled || !$("panel-system").hidden);

  function setSystem(partial) {
    model.setSystem(partial);
    configureShortcuts();
    sync();
    refreshContext();
    // Meeting devices feed the menu-bar menu.
    onDesktopChange?.();
  }

  async function configureShortcuts() {
    const mappings = state.connected ? hostShortcutMappings(state.system) : [];
    const stamp = JSON.stringify(mappings);
    if (stamp === shortcutStamp) return;
    shortcutStamp = stamp;
    try {
      const result = await window.zenShell?.configureSystemShortcuts?.(mappings);
      shortcutFailures = result?.failures || [];
    } catch {
      shortcutFailures = mappings.map((item) => item.accelerator);
    }
    syncMappingStatus();
  }

  // Controls sync on their own; this appears only when that failed.
  function syncMappingStatus() {
    const message = mappingError ||
      (state.connected && shortcutFailures.length
        ? `macOS already uses ${shortcutFailures.map(shortcutLabel).join(", ")}. Choose another control.`
        : "");
    $("systemMappingIssue").hidden = !message;
    $("systemMappingStatus").textContent = message;
    $("btnSyncSystemMappings").hidden = !mappingError;
  }

  async function applyMappingsWithinGate() {
    if (!kb.connected) {
      await configureShortcuts();
      return { localOnly: true, systemOk: true };
    }
    const plan = buildKeyActionPlan({}, state.system);
    for (const write of plan) {
      await kb.writeKeymapKey(0, CODE_TO_MATRIX_INDEX[write.keyCode], write.value);
    }
    const verified = await kb.readKeymapLayer(0);
    for (const write of plan) {
      const stored = verified[CODE_TO_MATRIX_INDEX[write.keyCode]];
      if (stored !== write.value) {
        throw new Error(`The ${keyLabel(write.keyCode)} control was not saved to the keyboard.`);
      }
    }
    await configureShortcuts();
    mappingError = "";
    syncMappingStatus();
    return { systemOk: true };
  }

  async function syncMappings() {
    try {
      await gate.run(applyMappingsWithinGate);
      toast("Key controls updated", "ok");
    } catch (error) {
      mappingError = error?.message || String(error);
    } finally {
      sync();
    }
  }

  function audioDevices(direction) {
    return (context.audio?.devices || []).filter((device) => device[direction]);
  }

  function fillDeviceSelect(id, direction, selected) {
    const select = $(id);
    const devices = audioDevices(direction);
    const signature = JSON.stringify(devices.map((device) => [
      device.uid,
      device.name,
      device[`default${direction[0].toUpperCase()}${direction.slice(1)}`],
    ]));
    if (select.dataset.signature !== signature) {
      select.innerHTML = "";
      select.append(option("", direction === "input" ? "Current microphone" : "Current output"));
      devices.forEach((device) => {
        const suffix = device[
          `default${direction[0].toUpperCase()}${direction.slice(1)}`
        ] ? " (current)" : "";
        select.append(option(device.uid, `${device.name}${suffix}`));
      });
      select.dataset.signature = signature;
    }
    select.value = [...select.options].some((item) => item.value === selected)
      ? selected
      : "";
  }

  // sync() runs on every chrome update (including slider drags elsewhere), so
  // rebuild these lists only when their data changed.
  let actionsStamp = "";
  let indicatorsStamp = "";

  function renderActions() {
    const stamp = JSON.stringify(state.system.keyActions);
    if (stamp === actionsStamp) return;
    actionsStamp = stamp;
    const list = $("systemActionList");
    list.innerHTML = "";
    state.system.keyActions.forEach((item) => {
      const action = SYSTEM_ACTION_BY_ID.get(item.action);
      const row = document.createElement("div");
      row.className = "system-row";
      const key = document.createElement("span");
      key.className = "system-row__key";
      key.textContent = keyActionTriggerLabel(item);
      const title = document.createElement("span");
      title.className = "system-row__name";
      title.textContent = action?.label || item.action;
      const remove = removeButton(`Remove ${keyActionTriggerLabel(item)}`);
      remove.addEventListener("click", () => {
        const next = systemDraft();
        next.keyActions = next.keyActions.filter((value) => value.id !== item.id);
        setSystem({ keyActions: next.keyActions });
        if (state.connected) syncMappings();
      });
      row.append(key, title, remove);
      list.append(row);
    });
    // The shortcut for tracks has nothing left to do once both keys use it.
    const actionFor = (code) =>
      state.system.keyActions.find((item) =>
        item.keyCode === code && item.triggerType !== "shortcut"
      )?.action;
    $("btnMediaPair").hidden = actionFor("PGUP") === "media-previous" &&
      actionFor("PGDN") === "media-next";
  }

  function renderIndicators() {
    const stamp = JSON.stringify(state.system.indicators.rules);
    if (stamp === indicatorsStamp) return;
    indicatorsStamp = stamp;
    const list = $("indicatorRuleList");
    list.innerHTML = "";
    state.system.indicators.rules.forEach((rule) => {
      const row = document.createElement("div");
      row.className = "system-row system-row--status";
      const swatch = document.createElement("span");
      swatch.className = "system-row__swatch";
      swatch.style.setProperty("--indicator-color", rule.color);
      const title = document.createElement("span");
      title.className = "system-row__name";
      title.textContent = rule.name;
      const target = document.createElement("span");
      target.className = "system-row__key";
      target.textContent = statusTarget(rule);
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "btn btn--sm";
      edit.textContent = "Edit";
      edit.setAttribute("aria-label", `Edit ${rule.name}`);
      edit.addEventListener("click", () => openIndicatorEditor(rule));
      const remove = removeButton(`Remove ${rule.name}`);
      remove.addEventListener("click", () => {
        const rules = state.system.indicators.rules.filter(
          (value) => value.id !== rule.id,
        );
        setSystem({
          indicators: {
            ...state.system.indicators,
            enabled: rules.length ? state.system.indicators.enabled : false,
            rules,
          },
        });
      });
      row.append(swatch, title, target, edit, remove);
      list.append(row);
    });
  }

  function paintIndicators() {
    const overlay = buildIndicatorOverlay(state.system, context);
    const stamp = JSON.stringify(overlay);
    if (stamp === overlayStamp) return;
    overlayStamp = stamp;
    state.statusOverlay = overlay;
    board.paint();
  }

  function syncContext() {
    const label = context.audio?.canMuteInput === false
      ? "Microphone (cannot be muted)"
      : context.audio?.micMuted === true
      ? "Microphone (muted)"
      : "Microphone";
    if ($("systemMicLabel").textContent !== label) {
      $("systemMicLabel").textContent = label;
    }
    paintIndicators();
  }

  let contextBusy = false;
  function scheduleContextRefresh() {
    clearTimeout(contextTimer);
    contextTimer = 0;
    if (!contextNeeded()) return;
    contextTimer = setTimeout(refreshContext, 1500);
  }

  async function refreshContext() {
    clearTimeout(contextTimer);
    contextTimer = 0;
    contextBusy = true;
    const generation = ++contextGeneration;
    try {
      const next = await window.zenShell?.getSystemContext?.(processDetectors());
      if (generation !== contextGeneration) return;
      if (next) {
        context = next;
        fillDeviceSelect("systemInputDevice", "input", state.system.audio.inputUid);
        fillDeviceSelect("systemOutputDevice", "output", state.system.audio.outputUid);
        syncContext();
      }
    } catch {
      // Keep the last known devices and try again on the next refresh.
    } finally {
      if (generation === contextGeneration) {
        contextBusy = false;
        scheduleContextRefresh();
      }
    }
  }

  function sync() {
    if (renderedProfile !== state.profile) {
      renderedProfile = state.profile;
      mappingError = "";
    }
    $("systemEnabled").checked = state.system.enabled;
    $("indicatorEnabled").checked = state.system.indicators.enabled;
    $("indicatorEnabled").disabled = !state.system.indicators.rules.length;
    $("btnSyncSystemMappings").disabled = !state.connected || gate.running;
    $("btnAddSystemAction").disabled = state.system.keyActions.length >=
      CONTROL_KEYS.length;
    fillDeviceSelect("systemInputDevice", "input", state.system.audio.inputUid);
    fillDeviceSelect("systemOutputDevice", "output", state.system.audio.outputUid);
    renderActions();
    renderIndicators();
    paintIndicators();
    syncMappingStatus();
    configureShortcuts();
    // A profile switch can turn on status indicators while polling is idle.
    if (!contextBusy && !contextTimer && contextNeeded()) refreshContext();
  }

  function openActionEditor() {
    if (state.system.keyActions.length >= CONTROL_KEYS.length) return;
    actionEditorReturn = document.activeElement;
    const used = new Set(state.system.keyActions.map((item) => item.keyCode));
    $("systemActionKey").innerHTML = "";
    CONTROL_KEYS.filter((key) => !used.has(key.code)).forEach((key) =>
      $("systemActionKey").append(option(key.code, key.label))
    );
    $("systemActionTrigger").value = "replace";
    document.querySelectorAll("[data-system-modifier]").forEach((input) => {
      input.checked = false;
    });
    syncActionEditor();
    $("systemActionEditor").hidden = false;
    $("systemActionKey").focus();
  }

  function closeActionEditor() {
    $("systemActionEditor").hidden = true;
    actionEditorReturn?.focus?.();
  }

  function saveAction() {
    const keyCode = $("systemActionKey").value;
    const action = $("systemActionType").value;
    const triggerType = $("systemActionTrigger").value === "shortcut"
      ? "shortcut"
      : "replace";
    const modifiers = [...document.querySelectorAll(
      "[data-system-modifier]:checked",
    )].map((input) => input.value);
    const actionDefinition = SYSTEM_ACTION_BY_ID.get(action);
    if (!keyCode || !actionDefinition) return;
    if (triggerType === "shortcut" && !modifiers.length) {
      toast("Choose at least one modifier", "error");
      document.querySelector("[data-system-modifier]")?.focus();
      return;
    }
    if (triggerType === "shortcut" && !actionDefinition.hostAction) return;
    const next = systemDraft();
    next.keyActions.push({
      id: crypto.randomUUID(),
      keyCode,
      action,
      triggerType,
      modifiers,
      originalValue: null,
    });
    setSystem({ keyActions: next.keyActions });
    closeActionEditor();
    // Match Remove and the Enabled switch: changes reach the keyboard at once.
    // While controls are paused there is nothing new to write.
    if (state.connected && state.system.enabled) syncMappings();
  }

  function syncActionEditor() {
    const shortcut = $("systemActionTrigger").value === "shortcut";
    $("systemModifierField").hidden = !shortcut;
    const selectedAction = $("systemActionType").value;
    const actions = SYSTEM_ACTIONS.filter((action) =>
      !shortcut || action.hostAction
    );
    $("systemActionType").innerHTML = "";
    actions.forEach((action) =>
      $("systemActionType").append(option(action.id, action.label))
    );
    $("systemActionType").value = actions.some(
      (action) => action.id === selectedAction,
    )
      ? selectedAction
      : shortcut
      ? "microphone-toggle"
      : actions[0]?.id || "";
  }

  function syncIndicatorEditorVisibility() {
    const process = $("indicatorSource").value === "process";
    const row = $("indicatorTargetType").value === "row";
    $("indicatorMatchField").hidden = !process;
    $("indicatorKeyField").hidden = row;
    $("indicatorRowField").hidden = !row;
  }

  function syncPriority() {
    const input = $("indicatorPriority");
    $("indicatorPriorityOut").textContent = input.value;
    input.style.setProperty("--range-progress", `${Number(input.value)}%`);
  }

  function openIndicatorEditor(rule = null, keyCode = null) {
    indicatorEditorReturn = document.activeElement;
    editingIndicatorId = rule?.id || null;
    $("indicatorEditorTitle").textContent = rule ? "Edit status" : "Add status";
    $("indicatorSource").value = rule?.source || "process";
    $("indicatorName").value = rule?.name || "";
    $("indicatorMatch").value = rule?.match || "";
    $("indicatorTargetType").value = rule?.targetType || "key";
    $("indicatorKey").value = rule?.keyCode || keyCode || "M";
    $("indicatorRow").value = String(rule?.row || 0);
    $("indicatorColor").value = rule?.color || "#7c5cff";
    $("indicatorPriority").value = String(rule?.priority ?? 50);
    syncPriority();
    syncIndicatorEditorVisibility();
    $("indicatorEditor").hidden = false;
    $("indicatorSource").focus();
  }

  function closeIndicatorEditor() {
    $("indicatorEditor").hidden = true;
    editingIndicatorId = null;
    indicatorEditorReturn?.focus?.();
  }

  function saveIndicator() {
    const source = $("indicatorSource").value;
    const match = $("indicatorMatch").value.trim().toLowerCase();
    if (source === "process" && !match) {
      $("indicatorMatch").focus();
      toast("Enter an app or command name", "error");
      return;
    }
    const rule = {
      id: editingIndicatorId || crypto.randomUUID(),
      enabled: true,
      source,
      name: $("indicatorName").value.trim() ||
        (source === "mic-muted"
          ? "Microphone muted"
          : source === "mic-live"
          ? "Microphone on"
          : match),
      match: source === "process" ? match : "",
      targetType: $("indicatorTargetType").value,
      keyCode: $("indicatorKey").value,
      row: Number($("indicatorRow").value),
      color: $("indicatorColor").value,
      priority: Number($("indicatorPriority").value),
    };
    const existing = state.system.indicators.rules.find(
      (value) => value.id === editingIndicatorId,
    );
    if (existing) rule.enabled = existing.enabled;
    // Edits keep the rule's place in the list; new rules go to the end.
    const rules = existing
      ? state.system.indicators.rules.map((value) =>
        value.id === existing.id ? rule : value
      )
      : [...state.system.indicators.rules, rule];
    setSystem({
      indicators: {
        enabled: true,
        rules,
      },
    });
    closeIndicatorEditor();
  }

  ROWS.flat().forEach((key) => $("indicatorKey").append(option(key.code, keyName(key.code))));
  KEY_ROW_NAMES.forEach((name, index) => $("indicatorRow").append(option(index, name)));

  $("systemEnabled").addEventListener("change", () => {
    setSystem({ enabled: $("systemEnabled").checked });
    if (state.connected) syncMappings();
  });
  $("indicatorEnabled").addEventListener("change", () => {
    setSystem({
      indicators: {
        ...state.system.indicators,
        enabled: $("indicatorEnabled").checked,
      },
    });
  });
  $("btnAddSystemAction").addEventListener("click", openActionEditor);
  $("btnCancelSystemAction").addEventListener("click", closeActionEditor);
  $("btnSaveSystemAction").addEventListener("click", saveAction);
  $("btnMediaPair").addEventListener("click", () => {
    const next = systemDraft();
    next.enabled = true;
    next.keyActions = next.keyActions.filter(
      (item) => !["PGUP", "PGDN"].includes(item.keyCode),
    );
    next.keyActions.push(
      {
        id: crypto.randomUUID(),
        keyCode: "PGUP",
        action: "media-previous",
        triggerType: "replace",
        modifiers: [],
        originalValue: null,
      },
      {
        id: crypto.randomUUID(),
        keyCode: "PGDN",
        action: "media-next",
        triggerType: "replace",
        modifiers: [],
        originalValue: null,
      },
    );
    model.setSystem(next);
    sync();
    if (state.connected) syncMappings();
  });
  $("btnSyncSystemMappings").addEventListener("click", syncMappings);
  $("systemInputDevice").addEventListener("change", () =>
    setSystem({ audio: { inputUid: $("systemInputDevice").value } })
  );
  $("systemOutputDevice").addEventListener("change", () =>
    setSystem({ audio: { outputUid: $("systemOutputDevice").value } })
  );
  $("systemActionTrigger").addEventListener("change", syncActionEditor);
  // Clicking a key on the status map edits its indicator, or adds one there.
  $("indicatorBoard").addEventListener("click", (event) => {
    const code = event.target.closest(".key")?.dataset.code;
    if (!code) return;
    const rule = state.system.indicators.rules.find((item) =>
      item.targetType === "key" && item.keyCode === code
    );
    openIndicatorEditor(rule || null, code);
  });
  $("btnCancelIndicator").addEventListener("click", closeIndicatorEditor);
  $("btnSaveIndicator").addEventListener("click", saveIndicator);
  $("indicatorSource").addEventListener("change", syncIndicatorEditorVisibility);
  $("indicatorTargetType").addEventListener("change", syncIndicatorEditorVisibility);
  $("indicatorPriority").addEventListener("input", syncPriority);
  // Works like a menu: each choice adds a status, then the menu resets.
  $("indicatorPreset").addEventListener("change", (event) => {
    const kind = event.target.value;
    event.target.value = "";
    if (!kind) return;
    if (kind === "custom") {
      openIndicatorEditor();
      return;
    }
    const key = { mic: "M", codex: "C", claude: "L", grok: "G" }[kind] || "M";
    const rules = [
      ...state.system.indicators.rules,
      createIndicatorPreset(kind, key),
    ];
    setSystem({ indicators: { enabled: true, rules } });
  });
  for (const id of ["systemActionEditor", "indicatorEditor"]) {
    $(id).addEventListener("click", (event) => {
      if (event.target !== $(id)) return;
      if (id === "systemActionEditor") closeActionEditor();
      else closeIndicatorEditor();
    });
  }
  document.addEventListener("keydown", (event) => {
    const openEditor = !$("indicatorEditor").hidden
      ? $("indicatorEditor")
      : !$("systemActionEditor").hidden
      ? $("systemActionEditor")
      : null;
    if (!openEditor) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (openEditor === $("indicatorEditor")) closeIndicatorEditor();
      else closeActionEditor();
      return;
    }
    if (event.key === "Tab") {
      const controls = [...openEditor.querySelectorAll(
        "button:not(:disabled), input:not(:disabled), select:not(:disabled)",
      )].filter((control) => !control.closest("[hidden]"));
      if (!controls.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  window.zenShell?.onSystemContext?.((partial) => {
    context = {
      ...context,
      ...partial,
      audio: partial.audio || context.audio,
      processes: partial.processes || context.processes,
    };
    syncContext();
  });
  window.zenShell?.onSystemActionError?.((message) => toast(message, "error"));

  const setLoginSwitch = (enabled) => {
    $("loginItemEnabled").checked = enabled === true;
  };
  window.zenShell?.getLoginItem?.().then(setLoginSwitch).catch(() => {
    $("loginItemEnabled").disabled = true;
  });
  window.zenShell?.onLoginItem?.(setLoginSwitch);
  $("loginItemEnabled").addEventListener("change", async (event) => {
    const wanted = event.target.checked;
    try {
      setLoginSwitch(await window.zenShell?.setLoginItem?.(wanted));
      toast(wanted ? "Zenblade will open at login" : "Zenblade will not open at login", "ok");
    } catch (error) {
      setLoginSwitch(!wanted);
      toast(error?.message || String(error), "error");
    }
  });
  const resumeContext = () => {
    if (contextNeeded()) refreshContext();
  };
  document.addEventListener("visibilitychange", resumeContext);
  document.addEventListener("zen:panel", resumeContext);

  refreshContext();
  sync();

  return {
    sync,
    refreshContext,
    applyMappingsWithinGate,
    connectionChanged: () => {
      mappingError = "";
      sync();
    },
  };
}
