// Browser smoke test via Edge headless + Chrome DevTools Protocol.
// Skips gracefully (exit 0) when Microsoft Edge is not installed.
// Usage: node tests/smoke-cdp.mjs
import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pageUrl = "file:///" + path.join(rootDir, "index.html").replace(/\\/g, "/") + "?debug=1";

const edgeCandidates = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];
const edge = edgeCandidates.find((p) => existsSync(p));
if (!edge) {
  console.log("skip - Edge/Chrome not found, browser smoke test skipped");
  process.exit(0);
}

const PORT = 9223;
const profileDir = path.join(os.tmpdir(), "kampus-maze-edge-profile");
try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* profile may not exist */ }

const child = spawn(edge, [
  "--headless=new",
  "--disable-gpu",
  "--no-first-run",
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profileDir}`,
  "about:blank",
], { stdio: "ignore", windowsHide: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForPageTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not ready yet */ }
    await sleep(250);
  }
  throw new Error("CDP endpoint never became ready");
}

function assert(cond, msg) {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
  console.log(`ok - ${msg}`);
}

let ws;
let failed = false;
try {
  const wsUrl = await waitForPageTarget();
  ws = new WebSocket(wsUrl);

  const pending = new Map();
  const pageErrors = [];
  let nextId = 1;

  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message}`));
      else resolve(msg.result);
      return;
    }
    if (msg.method === "Runtime.exceptionThrown") {
      pageErrors.push(msg.params.exceptionDetails?.text || "unknown exception");
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      pageErrors.push("console.error: " + (msg.params.args || []).map((a) => a.value || a.description || "").join(" "));
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evaluate = async (expression) => {
    const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error("page evaluate threw: " + (res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)));
    }
    return res.result.value;
  };

  const key = (code, type = "keydown") =>
    evaluate(`window.dispatchEvent(new KeyboardEvent('${type}', { code: '${code}', bubbles: true, cancelable: true }))`);

  await send("Runtime.enable");
  await send("Page.enable");
  await send("Page.navigate", { url: pageUrl });
  await sleep(1500);

  // Initial menu state
  const levelLabel = await evaluate(`document.getElementById('levelLabel').textContent`);
  assert(levelLabel.includes("Gerbang"), `initial HUD level label = "${levelLabel}"`);
  const heartsAria = await evaluate(`document.getElementById('hearts').getAttribute('aria-label')`);
  assert(heartsAria === "3 nyawa", `initial hearts = "${heartsAria}"`);
  assert(await evaluate(`!document.getElementById('menuScreen').hidden`), "menu overlay visible at start");

  // Start game by clicking the real button
  await evaluate(`document.getElementById('startBtn').click()`);
  await sleep(400);
  assert(await evaluate(`[...document.querySelectorAll('.overlay')].every(o => o.hidden)`), "no overlay after Mulai clicked (playing)");

  // Move right with keyboard, then release
  await key("ArrowRight");
  await sleep(600);
  await key("ArrowRight", "keyup");
  await sleep(200);
  assert(await evaluate(`[...document.querySelectorAll('.overlay')].every(o => o.hidden)`), "still playing after keyboard move");

  // Pause via P (key repeat guard smoke: second press resumes)
  await key("KeyP");
  await sleep(200);
  assert(await evaluate(`!document.getElementById('pauseScreen').hidden`), "P pauses game");
  await key("KeyP");
  await sleep(200);
  assert(await evaluate(`document.getElementById('pauseScreen').hidden`), "P resumes game");

  // Mute via M, twice
  await key("KeyM");
  await sleep(150);
  assert((await evaluate(`document.getElementById('muteBtn').textContent`)).includes("🔇"), "M mutes (icon becomes 🔇)");
  await key("KeyM");
  await sleep(150);
  assert((await evaluate(`document.getElementById('muteBtn').textContent`)).includes("🔊"), "M unmutes (icon becomes 🔊)");

  // D-pad pointerdown/up
  await evaluate(`document.querySelector('[data-dir="right"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7 }))`);
  await sleep(350);
  await evaluate(`document.querySelector('[data-dir="right"]').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7 }))`);
  await sleep(150);
  assert(await evaluate(`!document.querySelector('[data-dir="right"]').classList.contains('active')`), "D-pad releases cleanly on pointerup");
  assert(await evaluate(`[...document.querySelectorAll('.overlay')].every(o => o.hidden)`), "still playing after D-pad move");

  // Volume slider to 0, then mute button must escape the volume-0 trap
  await evaluate(`
    (() => {
      const el = document.getElementById('volumeInput');
      el.value = '0';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()
  `);
  await sleep(150);
  assert((await evaluate(`document.getElementById('muteBtn').textContent`)).includes("🔇"), "volume 0 shows mute icon");
  await evaluate(`document.getElementById('muteBtn').click()`);
  await sleep(150);
  const restored = await evaluate(`document.getElementById('volumeInput').value`);
  assert(restored === "50", `mute click at volume 0 restores slider (got ${restored})`);
  assert((await evaluate(`document.getElementById('muteBtn').textContent`)).includes("🔊"), "sound unmuted after trap escape");

  // Pause button + resume button
  await evaluate(`document.getElementById('pauseBtn').click()`);
  await sleep(200);
  assert(await evaluate(`!document.getElementById('pauseScreen').hidden`), "pause button opens pause overlay");
  await evaluate(`document.getElementById('resumeBtn').click()`);
  await sleep(200);
  assert(await evaluate(`document.getElementById('pauseScreen').hidden`), "resume button closes pause overlay");

  // Dosen boss: teleport into the player's corridor -> must spot & chase.
  assert(await evaluate(`!!(window.__kampusDebug && window.__kampusDebug.getBoss())`), "dosen boss exists");
  await evaluate(`window.__kampusDebug.teleportBoss(3, 1)`);
  await sleep(600);
  const bossState1 = await evaluate(`window.__kampusDebug.getBoss().state`);
  assert(bossState1 === "chase", `dosen chases after seeing player in corridor (got ${bossState1})`);

  // Player hides in tall grass far away -> dosen must stop chasing.
  await evaluate(`window.__kampusDebug.teleportPlayer(9, 2)`);
  await evaluate(`window.__kampusDebug.teleportBoss(1, 9)`);
  await sleep(800);
  const bossState2 = await evaluate(`window.__kampusDebug.getBoss().state`);
  assert(bossState2 !== "chase", `dosen loses player hiding in tall grass (got ${bossState2})`);

  // Every themed level loads and renders in the browser with its dosen boss.
  for (let idx = 1; idx <= 4; idx++) {
    const started = await evaluate(`window.__kampusDebug.startLevel(${idx})`);
    assert(started === true, `debug startLevel(${idx}) succeeds`);
    await sleep(350);
    assert(await evaluate(`!!window.__kampusDebug.getBoss()`), `level ${idx + 1} has a dosen boss`);
    assert(
      await evaluate(`[...document.querySelectorAll('.overlay')].every(o => o.hidden)`),
      `level ${idx + 1} is playing (no overlay)`,
    );
  }

  assert(pageErrors.length === 0, `no page JS errors (got: ${pageErrors.join(" | ") || "none"})`);

  console.log("\nBrowser smoke test passed.");
} catch (err) {
  failed = true;
  console.error(`\nSMOKE TEST FAILED: ${err.message}`);
} finally {
  try { if (ws) ws.close(); } catch { /* ignore */ }
  try { child.kill("SIGKILL"); } catch { /* ignore */ }
  await sleep(500);
  try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* ignore locked leftovers */ }
  process.exit(failed ? 1 : 0);
}
