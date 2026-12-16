// Live harness for Roam Margin Notes over Roam Desktop CDP (:9223). Addresses ONE target by its exact id.
// usage: node tools/live/mn-live.mjs <cmd> [arg] [arg2]
//   state     — graph, page, installed entry, whether our live build is loaded
//   inject    — unload the installed developer entry, load ./extension.js (+css) from a Blob URL with an extensionAPI stand-in
//   restore   — unload the live build, load the installed developer entry again, report its state
//   eval      — evaluate arg (JS expression, awaited)
//   evalfile  — evaluate the JS file at arg (awaited)
//   shot      — screenshot to arg; optional clip "x,y,w,h" in CSS px (scaled by devicePixelRatio and zoom)
//   input     — trusted CDP input steps (JSON or file): {t:"move"|"down"|"up"|"click"|"key"|"text"|"wait"|"drag"}
//   profile   — CPU profile while running input steps from arg; writes arg2 (.cpuprofile)
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = process.env.CDP_PORT || 9223;
const TARGET = "E9AAAAEF9FC6E70F172B23266F567BD8";
const ENTRY = "https://svyk.github.io/roam-margin-notes/";
const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const [, , cmd, arg, arg2] = process.argv;

async function target() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json`);
  const t = (await res.json()).find((x) => x.id === TARGET);
  if (!t) { console.error(`target ${TARGET} not found: no live work`); process.exit(3); }
  if (!/#\/app\/Readwisenotes(\/|$)/.test(t.url || "")) { console.error(`target shows another graph: ${t.url}`); process.exit(3); }
  return t;
}

function connect(url) {
  return new Promise((ok, bad) => { const ws = new WebSocket(url); ws.onopen = () => ok(ws); ws.onerror = bad; });
}
let nextId = 1;
function rpc(ws, method, params = {}) {
  const id = nextId++;
  return new Promise((ok) => {
    const on = (ev) => { const m = JSON.parse(ev.data); if (m.id === id) { ws.removeEventListener("message", on); ok(m.result || m); } };
    ws.addEventListener("message", on);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function session() { const t = await target(); return connect(t.webSocketDebuggerUrl); }
async function evaluate(ws, expression) {
  const r = await rpc(ws, "Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, timeout: 60000 });
  if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)).slice(0, 3000));
  return r.result?.value;
}
const print = (v) => console.log(typeof v === "string" ? v : JSON.stringify(v, null, 1));

const STATE = `(() => {
  const ext = roamAlphaAPI.depot.getInstalledExtensions?.() || {};
  const entry = Object.values(ext).find((e) => String(e.id).includes("roam-margin-notes"));
  return { graph: roamAlphaAPI.graph.name, page: location.hash, entry, live: !!window.__mnLive, api: window.RoamMarginNotes ? window.RoamMarginNotes.version : null };
})()`;

const ws = await session();
try {
  if (cmd === "state") print(await evaluate(ws, STATE));
  else if (cmd === "inject") {
    const code = await readFile(`${repo}/extension.js`, "utf8");
    const css = await readFile(`${repo}/extension.css`, "utf8");
    print(await evaluate(ws, `(async () => {
      const ext = roamAlphaAPI.depot.getInstalledExtensions() || {};
      const entry = Object.values(ext).find((e) => String(e.id).includes("roam-margin-notes"));
      if (entry && entry.running) await roamAlphaAPI.depot.developer.unload({ id: entry.id });
      if (window.__mnLive?.unload) { try { await window.__mnLive.unload(); } catch (e) { console.error(e); } }
      document.querySelectorAll("#mn-live-css").forEach((n) => n.remove());
      const style = document.createElement("style"); style.id = "mn-live-css"; style.textContent = ${JSON.stringify(css)}; document.head.append(style);
      const url = URL.createObjectURL(new Blob([${JSON.stringify(code)}], { type: "text/javascript" }));
      const mod = await import(url);
      const store = new Map(Object.entries(JSON.parse(localStorage.getItem("mn-live-settings") || "{}")));
      const persist = () => localStorage.setItem("mn-live-settings", JSON.stringify(Object.fromEntries(store)));
      let panel = null;
      const R = roamAlphaAPI.ui;
      const wrap = (ns) => ns ? { addCommand: (c) => ns.addCommand(c), removeCommand: (c) => ns.removeCommand(c) } : undefined;
      const extensionAPI = {
        settings: { get: (k) => store.has(k) ? store.get(k) : null, set: async (k, v) => { store.set(k, v); persist(); }, getAll: () => Object.fromEntries(store), panel: { create: async (c) => { panel = c; } } },
        ui: { commandPalette: wrap(R.commandPalette), slashCommand: wrap(R.slashCommand), blockContextMenu: wrap(R.blockContextMenu), getFocusedBlock: () => R.getFocusedBlock() },
      };
      const t0 = performance.now();
      await mod.default.onload({ extensionAPI, extension: { version: "live" } });
      window.__mnLive = { mod, extensionAPI, panel: () => panel, store, unload: async () => { await mod.default.onunload(); document.querySelectorAll("#mn-live-css").forEach((n) => n.remove()); URL.revokeObjectURL(url); } };
      return { loadMs: Math.round(performance.now() - t0), entry: entry ? entry.id : null, api: window.RoamMarginNotes?.version };
    })()`));
  } else if (cmd === "restore") {
    print(await evaluate(ws, `(async () => {
      if (window.__mnLive?.unload) { try { await window.__mnLive.unload(); } catch (e) { console.error(e); } }
      delete window.__mnLive;
      const left = { rmn: document.querySelectorAll("[class*=rmn-]").length, mgn: document.querySelectorAll(".mgn-root").length, api: typeof window.RoamMarginNotes };
      const ext = roamAlphaAPI.depot.getInstalledExtensions() || {};
      const entry = Object.values(ext).find((e) => String(e.id).includes("roam-margin-notes"));
      if (entry && !entry.running) await roamAlphaAPI.depot.developer.load({ id: entry.id });
      await new Promise((r) => setTimeout(r, 1500));
      const after = Object.values(roamAlphaAPI.depot.getInstalledExtensions() || {}).find((e) => String(e.id).includes("roam-margin-notes"));
      return { left, entry: after };
    })()`));
  } else if (cmd === "eval") print(await evaluate(ws, arg));
  else if (cmd === "evalfile") print(await evaluate(ws, await readFile(arg, "utf8")));
  else if (cmd === "shot") {
    let clip;
    if (arg2) {
      const [x, y, w, h] = arg2.split(",").map(Number);
      clip = { x, y, width: w, height: h, scale: 1 };
    }
    const shot = await rpc(ws, "Page.captureScreenshot", { format: "png", ...(clip ? { clip } : {}) });
    await writeFile(arg, Buffer.from(shot.data, "base64"));
    console.log("saved", arg);
  } else if (cmd === "input" || cmd === "profile") {
    const steps = JSON.parse(arg.trim().startsWith("[") ? arg : await readFile(arg, "utf8"));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const mods = (m = []) => (m.includes("alt") ? 1 : 0) | (m.includes("ctrl") ? 2 : 0) | (m.includes("meta") ? 4 : 0) | (m.includes("shift") ? 8 : 0);
    const mouse = (type, x, y, extra = {}) => rpc(ws, "Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...extra });
    if (cmd === "profile") { await rpc(ws, "Profiler.enable"); await rpc(ws, "Profiler.setSamplingInterval", { interval: 100 }); await rpc(ws, "Profiler.start"); }
    for (const s of steps) {
      if (s.t === "move") await rpc(ws, "Input.dispatchMouseEvent", { type: "mouseMoved", x: s.x, y: s.y, button: "none", buttons: 0, modifiers: mods(s.mods) });
      else if (s.t === "down") await mouse("mousePressed", s.x, s.y, { modifiers: mods(s.mods) });
      else if (s.t === "up") await mouse("mouseReleased", s.x, s.y, { modifiers: mods(s.mods) });
      else if (s.t === "click") {
        for (let c = 1; c <= (s.count || 1); c += 1) {
          await mouse("mousePressed", s.x, s.y, { clickCount: c, modifiers: mods(s.mods) });
          await mouse("mouseReleased", s.x, s.y, { clickCount: c, modifiers: mods(s.mods) });
          await sleep(30);
        }
      } else if (s.t === "drag") {
        const n = s.steps || 12;
        await rpc(ws, "Input.dispatchMouseEvent", { type: "mouseMoved", x: s.x1, y: s.y1, button: "none", buttons: 0 });
        await mouse("mousePressed", s.x1, s.y1);
        for (let i = 1; i <= n; i += 1) {
          await rpc(ws, "Input.dispatchMouseEvent", { type: "mouseMoved", x: s.x1 + ((s.x2 - s.x1) * i) / n, y: s.y1 + ((s.y2 - s.y1) * i) / n, button: "left", buttons: 1 });
          await sleep(16);
        }
        await mouse("mouseReleased", s.x2, s.y2);
      } else if (s.t === "key") {
        const base = { key: s.key, code: s.code || s.key, windowsVirtualKeyCode: s.vk || 0, modifiers: mods(s.mods) };
        await rpc(ws, "Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
        if (s.char) await rpc(ws, "Input.dispatchKeyEvent", { type: "char", text: s.char, ...base });
        await rpc(ws, "Input.dispatchKeyEvent", { type: "keyUp", ...base });
      } else if (s.t === "text") await rpc(ws, "Input.insertText", { text: s.text });
      else if (s.t === "wait") await sleep(s.ms || 100);
      if (s.pause) await sleep(s.pause);
    }
    if (cmd === "profile") {
      const { profile } = await rpc(ws, "Profiler.stop");
      await writeFile(arg2, JSON.stringify(profile));
      console.log("profile saved", arg2, "nodes", profile.nodes.length);
    } else console.log("input done", steps.length);
  } else {
    console.error("usage: state|inject|restore|eval|evalfile|shot|input|profile");
    process.exitCode = 1;
  }
} catch (e) {
  console.error("ERROR", e.message);
  process.exitCode = 2;
} finally {
  ws.close();
}
