export const SETTING_IDS = Object.freeze({
  enabled: "show-margin-notes",
});

export async function initializeSettings(extensionAPI) {
  if (
    extensionAPI.settings.canSet !== false
    && extensionAPI.settings.get(SETTING_IDS.enabled) == null
  ) {
    await extensionAPI.settings.set(SETTING_IDS.enabled, true);
  }
}

export function createSettingsPanel(onEnabledChange) {
  return {
    tabTitle: "Margin Notes",
    settings: [
      {
        id: SETTING_IDS.enabled,
        name: "Show margin notes",
        description: "Display #sidenote child blocks as muted notes in the page margin.",
        action: {
          type: "switch",
          onChange: (event) => {
            const enabled = event.target.checked;
            if (typeof onEnabledChange === "function") {
              try {
                const result = onEnabledChange(enabled);
                if (result && typeof result.then === "function") void result.catch((error) => {
                  console.warn("[roam-margin-notes] onEnabledChange failed", error);
                });
              } catch (error) {
                console.warn("[roam-margin-notes] onEnabledChange failed", error);
              }
            }
          },
        },
      },
    ],
  };
}