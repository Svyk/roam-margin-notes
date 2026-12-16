// The page layer of Roam Margin Notes: data, overlay, commands. Everything long-lived goes through the lifecycle.

import { createData } from "./data.js";
import { roamHost } from "./roam-host.js";
import { createOverlay, OWNER } from "./overlay.js";
import { panelConfig, readSettings, seedDefaults } from "./settings.js";
import { createLinkPick } from "./link-pick.js";
import { createActions } from "./actions.js";
import { createDecorator } from "./decorate.js";
import { createHover } from "./hover.js";
import { createApi, installApi } from "./api.js";

export const COMMANDS = {
  note: "Margin Notes: Note on selection",
  link: "Margin Notes: Link note to…",
  selected: "Margin Notes: Link selected blocks to a new note",
  show: "Margin Notes: Show links on this page",
};
export const MENU = { note: "Margin note", link: "Link note to…", selected: "Link selected blocks to a new note", show: "Show links on this page" };

export async function installMargin({ extensionAPI, roam, lifecycle, doc = globalThis.document, host = null, version = null }) {
  const store = host || roamHost(roam);
  const data = createData(store);
  const overlay = createOverlay(doc);
  lifecycle.add(() => overlay.destroy());
  const settings = () => readSettings(extensionAPI);
  if (extensionAPI.settings?.panel?.create) {
    await seedDefaults(extensionAPI);
    await lifecycle.settingsPanel(extensionAPI, panelConfig());
  }
  const toast = (message) => overlay.toast(message);
  const blockString = (uid) => store.block(uid)?.string ?? "";
  const listeners = new Set();
  const wrote = (uids) => { for (const fn of listeners) fn(uids); };
  data.onWrite((noteUid) => wrote([noteUid]));
  const linkPick = createLinkPick({ doc, overlay, data, owner: OWNER, settings, toast, blockString, onLinked: (uid) => wrote([uid]) });
  lifecycle.add(() => linkPick.destroy());
  const actions = createActions({ roam, doc, data, settings, toast, linkPick, onWrote: wrote });
  const hover = createHover({ doc, data, overlay, owner: OWNER, roam, settings, linksShown: (uid) => decorator.linksShown(uid) });
  lifecycle.add(() => hover.destroy());
  const decorator = createDecorator({ doc, data, overlay, owner: OWNER, roam, toast, onHover: (note, link, chip) => hover.chip(note, link, chip) });
  lifecycle.add(() => decorator.destroy());
  listeners.add((uids) => { decorator.refresh(uids); hover.invalidate(); });
  const api = createApi({ version, data, actions, decorator, hover });
  lifecycle.add(installApi(doc.defaultView, api));
  const toggleLinks = () => toast(hover.toggleAll() ? "Showing every link on this page." : "Links hidden.");
  decorator.start();

  const run = (fn) => () => { void Promise.resolve().then(fn).catch((error) => { console.error("[roam-margin-notes]", error); toast("Something went wrong."); }); };
  const palette = extensionAPI.ui.commandPalette;
  await lifecycle.command(palette, { label: COMMANDS.note, callback: run(() => actions.noteOnSelection()) });
  await lifecycle.command(palette, { label: COMMANDS.link, callback: run(() => actions.startLink()) });
  await lifecycle.command(palette, { label: COMMANDS.selected, callback: run(() => actions.linkSelected()) });
  await lifecycle.command(palette, { label: COMMANDS.show, callback: run(toggleLinks) });

  const menu = extensionAPI.ui.blockContextMenu;
  if (menu?.addCommand) {
    const ctx = (c) => ({ uid: c?.["block-uid"], windowId: c?.["window-id"] });
    await menu.addCommand({ label: MENU.note, callback: (c) => run(() => actions.noteOnSelection(ctx(c)))() });
    await menu.addCommand({ label: MENU.link, callback: (c) => run(() => actions.startLink(ctx(c)))() });
    await menu.addCommand({ label: MENU.selected, callback: (c) => run(() => actions.linkSelected(ctx(c)))() });
    await menu.addCommand({ label: MENU.show, callback: () => run(toggleLinks)() });
    lifecycle.add(() => {
      for (const label of Object.values(MENU)) {
        try { menu.removeCommand?.({ label }); } catch (error) { console.warn("[roam-margin-notes] blockContextMenu remove failed", error); }
      }
    });
  }

  return {
    data,
    overlay,
    settings,
    actions,
    linkPick,
    decorator,
    hover,
    api,
    onWrote(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
