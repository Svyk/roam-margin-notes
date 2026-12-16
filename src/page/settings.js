// Settings with their defaults. extensionAPI.settings.get returns null when a key was never set.

import { DEFAULT_LABEL } from "../core/index.js";

export const KEYS = {
  label: "default-label",
  wrap: "wrap-selection",
  side: "side-view-on-note",
  fold: "fold-link-lines",
  hover: "lines-on-hover",
};

const flag = (value) => value !== false && value !== "false";

export function readSettings(extensionAPI) {
  const get = (key) => {
    try { return extensionAPI?.settings?.get?.(key) ?? null; } catch { return null; }
  };
  const label = get(KEYS.label);
  return {
    label: typeof label === "string" && label.trim() ? label.trim() : DEFAULT_LABEL,
    wrap: flag(get(KEYS.wrap)),
    side: flag(get(KEYS.side)),
    fold: flag(get(KEYS.fold)),
    hover: flag(get(KEYS.hover)),
  };
}

export const TAB_TITLE = "Margin Notes";

// The panel rows. Switches show the stored value, so a key never set is seeded on with its default.
export function panelConfig(onChange = () => {}) {
  const sw = (id, name, description) => ({ id, name, description, action: { type: "switch", onChange: () => onChange(id) } });
  return {
    tabTitle: TAB_TITLE,
    settings: [
      { id: KEYS.label, name: "Default label", description: `Label of a new link (no colons). Empty: "${DEFAULT_LABEL}".`, action: { type: "input", placeholder: DEFAULT_LABEL, onChange: () => onChange(KEYS.label) } },
      sw(KEYS.wrap, "Wrap the selection as a highlight", "Note on selection and pick mode put ^^ ^^ around selected words."),
      sw(KEYS.side, "Side view when a note is made", "The block gets Roam's Side view so the note sits beside it."),
      sw(KEYS.fold, "Fold link lines under a note", "A new note is folded so its label:: lines stay out of the way."),
      sw(KEYS.hover, "Lines on hover", "Hovering a chip or a highlight with notes draws lines to them."),
    ],
  };
}

export async function seedDefaults(extensionAPI) {
  const s = extensionAPI?.settings;
  if (!s?.set || s.canSet === false) return [];
  const seeded = [];
  for (const id of [KEYS.wrap, KEYS.side, KEYS.fold, KEYS.hover]) {
    let value = null;
    try { value = s.get(id); } catch { value = null; }
    if (value == null) { await s.set(id, true); seeded.push(id); }
  }
  return seeded;
}
