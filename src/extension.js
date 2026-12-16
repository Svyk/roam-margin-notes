import { createLifecycle } from "./lifecycle.js";
import { installCommands } from "./commands.js";
import { installMargin } from "./page/app.js";

let activeLifecycle = null;

export async function onload({ extensionAPI, extension }) {
  if (!extensionAPI) throw new TypeError("Roam did not provide extensionAPI");
  if (activeLifecycle) await activeLifecycle.dispose();

  const lifecycle = createLifecycle();
  activeLifecycle = lifecycle;
  const roamAlphaAPI = typeof window !== "undefined" ? window.roamAlphaAPI : undefined;
  try {
    await installCommands({ extensionAPI, roamAlphaAPI, lifecycle });
    const doc = typeof document !== "undefined" ? document : null;
    if (doc && roamAlphaAPI) await installMargin({ extensionAPI, roam: roamAlphaAPI, lifecycle, doc, version: extension?.version });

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
  if (lifecycle) await lifecycle.dispose();
  console.info("[roam-margin-notes] Unloaded");
}

export default { onload, onunload };