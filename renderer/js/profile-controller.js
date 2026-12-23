import { PROFILE_COUNT, reconcileLighting } from "./protocol.js";
import { applyProfile, profileApplyComplete } from "./device-ops.js";

export function createProfileController({
  kb,
  model,
  state,
  gate,
  writeFeel,
  writeSystem,
  sync,
  toast,
  onLightingRead,
  onLightingApplied,
  onSyncChange,
}) {
  const setSyncIncomplete = (value) => {
    state.syncIncomplete = value;
    onSyncChange?.();
  };

  async function select(index, { quiet = false } = {}) {
    const target = Math.max(
      0,
      Math.min(PROFILE_COUNT - 1, Number(index) | 0),
    );
    if (target === state.profile) return { ok: true, unchanged: true };
    return gate.run(async () => {
      const previous = state.profile;
      model.selectProfile(target);
      sync();
      if (!kb.connected) {
        if (!quiet) toast(`${model.labelFor(target)} selected`, "ok");
        return { ok: true, localOnly: true };
      }
      const result = await applyProfile(kb, state, writeFeel, writeSystem);
      if (result.lightingOk) onLightingApplied?.(state.lighting);
      if (profileApplyComplete(result)) {
        setSyncIncomplete(null);
        if (!quiet) toast(`${model.labelFor(target)} applied`, "ok");
        return { ok: true, result };
      }
      if (!result.deviceProfileOk) {
        model.selectProfile(previous);
        sync();
        if (!quiet) {
          toast(
            `${model.labelFor(target)} could not be selected on the keyboard`,
            "error",
          );
        }
        return { ok: false, result };
      }
      setSyncIncomplete({ profile: target, result });
      if (!quiet) {
        toast(
          `${model.labelFor(target)} was only partly applied. Re-apply it on the Profiles page.`,
          "error",
        );
      }
      return { ok: false, result };
    });
  }

  async function retry() {
    if (!state.syncIncomplete) return;
    const result = await gate.run(() =>
      applyProfile(kb, state, writeFeel, writeSystem)
    );
    if (result.lightingOk) onLightingApplied?.(state.lighting);
    if (profileApplyComplete(result)) {
      setSyncIncomplete(null);
      toast(`${model.labelFor(state.profile)} applied`, "ok");
    } else {
      toast("The profile was only partly applied. Reconnect the keyboard and try again.", "error");
    }
  }

  async function applyCurrentWithinGate({ quiet = false, silent = false } = {}) {
    if (!kb.connected) return { localOnly: true };
    const result = await applyProfile(kb, state, writeFeel, writeSystem);
    if (result.lightingOk) onLightingApplied?.(state.lighting);
    if (profileApplyComplete(result)) {
      setSyncIncomplete(null);
      if (!quiet) toast(`${model.labelFor(state.profile)} applied`, "ok");
    } else {
      setSyncIncomplete({ profile: state.profile, result });
      if (!silent) {
        toast("The profile was only partly applied. Re-apply it on the Profiles page.", "error");
      }
    }
    return result;
  }

  async function applyCurrent(options = {}) {
    if (!kb.connected) return { localOnly: true };
    return gate.run(() => applyCurrentWithinGate(options),
    );
  }

  async function refresh({ restoreFeel = false, quiet = false } = {}) {
    if (!kb.connected) throw new Error("Connect the keyboard first");
    const result = {
      profileOk: false,
      lightingOk: false,
      feelOk: !restoreFeel,
      systemOk: !writeSystem,
    };
    try {
      const profile = Math.max(
        0,
        Math.min(PROFILE_COUNT - 1, await kb.readProfile()),
      );
      if (profile !== state.profile) model.selectProfile(profile);
      result.profileOk = true;
    } catch (error) {
      result.profileError = error;
    }
    try {
      const lighting = reconcileLighting(await kb.readLighting(), state.lighting);
      if (result.profileOk) {
        model.setLighting(lighting, { persist: false });
        model.persist(true);
        onLightingRead?.(lighting);
      }
      result.lightingOk = true;
    } catch (error) {
      result.lightingError = error;
    }
    if (restoreFeel && result.profileOk) {
      try {
        await writeFeel();
        result.feelOk = true;
      } catch (error) {
        result.feelError = error;
      }
    }
    if (writeSystem && result.profileOk) {
      try {
        await writeSystem();
        result.systemOk = true;
      } catch (error) {
        result.systemError = error;
      }
    }
    sync();
    if (
      result.profileOk &&
      result.lightingOk &&
      result.feelOk &&
      result.systemOk
    ) {
      setSyncIncomplete(null);
      // quiet suppresses automatic startup success; user Refresh still toasts.
      if (!quiet) toast("Settings read from the keyboard", "ok");
    } else if (!result.profileOk) {
      setSyncIncomplete(null);
      toast(
        "The current profile could not be read. Reconnect the keyboard, then refresh.",
        "error",
      );
    } else {
      setSyncIncomplete({ profile: state.profile, result });
      toast("Some settings did not reach the keyboard. Re-apply the profile on the Profiles page.", "error");
    }
    return result;
  }

  return {
    select,
    refresh,
    retry,
    applyCurrent,
    applyCurrentWithinGate,
  };
}
