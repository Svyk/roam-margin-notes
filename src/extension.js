import { createLifecycle } from "./lifecycle.js";
import { createSettingsPanel, initializeSettings, SETTING_IDS } from "./settings.js";
import { installCommands } from "./commands.js";
import { installDisplay, teardownDisplay, applyEnabled } from "./overlay.js";

let activeLifecycle = null;
let onEnabledChangeRegistered = null;

export async function onload({ extensionAPI, extension }) {
  if (!extensionAPI) throw new TypeError("Roam did not provide extensionAPI");
  if (activeLifecycle) await activeLifecycle.dispose();

  const lifecycle = createLifecycle();
  activeLifecycle = lifecycle;
  const roamAlphaAPI = typeof window !== "undefined" ? window.roamAlphaAPI : undefined;
  try {
    await initializeSettings(extensionAPI);

    onEnabledChangeRegistered = async (enabled) => {
      applyEnabled(enabled, { extensionAPI, roamAlphaAPI, lifecycle });
    };

    await lifecycle.settingsPanel(extensionAPI, createSettingsPanel(onEnabledChangeRegistered));
    await installCommands({
      extensionAPI,
      roamAlphaAPI,
      lifecycle,
      applyEnabled: onEnabledChangeRegistered,
    });

    const enabled = extensionAPI.settings.get(SETTING_IDS.enabled);
    if (enabled !== false && typeof document !== "undefined") {
      installDisplay({ extensionAPI, roamAlphaAPI, lifecycle, enabledFlag: enabled });
    }

    console.info(`[roam-margin-notes] Loaded v${extension?.version || "development"}`);
  } catch (error) {
    if (activeLifecycle === lifecycle) activeLifecycle = null;
    await lifecycle.dispose().catch((cleanupError) => console.error(cleanupError));
    throw error;
  }

  return async () => {
    if (activeLifecycle === lifecycle) activeLifecycle = null;
    await lifecycle.dispose();
  };
}

export async function onunload() {
  const lifecycle = activeLifecycle;
  activeLifecycle = null;
  onEnabledChangeRegistered = null;
  if (lifecycle) await lifecycle.dispose();
  console.info("[roam-margin-notes] Unloaded");
}

export default { onload, onunload };