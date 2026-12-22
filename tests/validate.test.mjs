import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import path from "node:path";

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (rel) => readFileSync(path.join(rootDir, rel), "utf8");

function loadInSandbox(rel) {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  sandbox.console = console;
  vm.createContext(sandbox);
  vm.runInContext(read(rel), sandbox, { filename: rel });
  return sandbox;
}

// ---- LEVELS ----
const levelSandbox = loadInSandbox("levels.js");
const LEVELS = levelSandbox.LEVELS;
assert.ok(Array.isArray(LEVELS), "LEVELS must be an array");
assert.equal(LEVELS.length, 5, "game must have exactly 5 campus levels");

function bfs(map, start, blockedChars) {
  const rows = map.length;
  const cols = map[0].length;
  const seen = new Set([`${start.x},${start.y}`]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = cur.x + dx;
      const y = cur.y + dy;
      if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
      const key = `${x},${y}`;
      if (seen.has(key)) continue;
      const ch = map[y][x];
      if (ch === "#" || blockedChars.includes(ch)) continue;
      seen.add(key);
      queue.push({ x, y });
    }
  }
  return seen;
}

LEVELS.forEach((level, idx) => {
  const label = `Level ${idx + 1} (${level.name})`;
  assert.ok(level.name, `${label}: missing name`);
  assert.ok(level.itemLabel, `${label}: missing itemLabel`);
  assert.ok(level.exitLabel, `${label}: missing exitLabel`);
  assert.ok(level.theme && level.theme.wall && level.theme.floorA, `${label}: missing theme`);
  assert.ok(
    ["bush", "bookshelf", "desk", "stall", "aula"].includes(level.theme.style),
    `${label}: theme.style must be a known room style, got ${level.theme.style}`,
  );
  assert.ok(typeof level.theme.effectHint === "string" && level.theme.effectHint.length > 0, `${label}: missing effectHint`);
  assert.ok(level.theme.boss && level.theme.boss.name && level.theme.boss.accessory, `${label}: missing boss info`);

  const map = level.map;
  assert.ok(map.length >= 9, `${label}: map too short`);
  const width = map[0].length;
  assert.ok(width >= 13, `${label}: map too narrow`);

  let starts = 0;
  let exits = 0;
  let items = 0;
  let hearts = 0;
  let enemies = 0;
  let bosses = 0;
  let effectTiles = 0;
  let start = null;

  map.forEach((rowStr, y) => {
    assert.equal(rowStr.length, width, `${label}: row ${y} has different length`);
    // Border must be wall, except a possible edge exit tile.
    assert.ok(rowStr[0] === "#" || rowStr[0] === "X", `${label}: left border row ${y} not wall: ${rowStr[0]}`);
    const last = rowStr[rowStr.length - 1];
    assert.ok(last === "#" || last === "X", `${label}: right border row ${y} not wall: ${last}`);
    [...rowStr].forEach((ch, x) => {
      if (ch === "P") { starts++; start = { x, y }; }
      if (ch === "X") exits++;
      if (ch === "o") items++;
      if (ch === "+") hearts++;
      if (ch === "T" || ch === "D") enemies++;
      if (ch === "Q") bosses++;
      if ("%rnbwsR".includes(ch)) effectTiles++;
      assert.ok("#.PXo+TDQ%rnbwsR".includes(ch), `${label}: unknown char '${ch}' at ${x},${y}`);
    });
  });

  assert.equal(map[0].replace(/X/g, "#"), "#".repeat(width), `${label}: top border must be wall`);
  assert.equal(map[map.length - 1].replace(/X/g, "#"), "#".repeat(width), `${label}: bottom border must be wall`);
  assert.equal(starts, 1, `${label}: exactly one player start required`);
  assert.equal(exits, 1, `${label}: exactly one exit required`);
  assert.ok(items >= 3, `${label}: at least 3 collectibles required, got ${items}`);
  assert.ok(enemies >= 1, `${label}: at least 1 enemy required`);
  assert.equal(bosses, 1, `${label}: exactly one dosen boss (Q) required`);
  assert.ok(effectTiles >= 2, `${label}: at least 2 room-effect tiles required, got ${effectTiles}`);

  // Items/hearts/enemies/boss/effect tiles must be reachable WITHOUT passing through the locked exit.
  const reachableNoExit = bfs(map, start, ["X"]);
  map.forEach((rowStr, y) => {
    [...rowStr].forEach((ch, x) => {
      if (["o", "+", "T", "D", "Q", "%", "r", "n", "b", "w", "s", "R"].includes(ch)) {
        assert.ok(
          reachableNoExit.has(`${x},${y}`),
          `${label}: '${ch}' at ${x},${y} unreachable without exit (soft-lock risk)`,
        );
      }
    });
  });

  // Exit must be reachable when unlocked (normal walkable tile).
  const reachableOpen = bfs(map, start, []);
  let exitPos = null;
  map.forEach((rowStr, y) => [...rowStr].forEach((ch, x) => { if (ch === "X") exitPos = { x, y }; }));
  assert.ok(reachableOpen.has(`${exitPos.x},${exitPos.y}`), `${label}: exit unreachable from start`);

  console.log(`ok - ${label}: items=${items} hearts=${hearts} enemies=${enemies} boss=${level.theme.boss.name} effectTiles=${effectTiles} size=${width}x${map.length}`);
});

// ---- AUDIO (no AudioContext: must never throw) ----
const audioSandbox = loadInSandbox("audio.js");
const SoundEngine = audioSandbox.SoundEngine;
assert.equal(typeof SoundEngine, "function", "SoundEngine class must be exported");
const sound = new SoundEngine();
assert.equal(sound.setVolume(2), 1, "volume clamps to 1");
assert.equal(sound.setVolume(-1), 0, "volume clamps to 0");
assert.equal(sound.setVolume(0.5), 0.5);
assert.equal(sound.setMuted(true), true);
assert.equal(sound.effectiveVolume(), 0);
assert.equal(sound.toggleMute(), false);
assert.equal(sound.effectiveVolume(), 0.5);
// None of these may throw without AudioContext.
sound.uiClick();
sound.pickup(2);
sound.heart();
sound.doorUnlock();
sound.hurt();
sound.alert();
sound.rustle();
sound.levelComplete();
sound.gameOver();
sound.victory();
assert.equal(sound.startMusic(), false, "startMusic without AudioContext returns false");
sound.stopMusic();
console.log("ok - SoundEngine safe without AudioContext + volume/mute logic");

// ---- HTML <-> JS wiring ----
const html = read("index.html");
const gameJs = read("game.js");
const audioJs = read("audio.js");
const ids = [...gameJs.matchAll(/getElementById\(["']([^"']+)["']\)/g)].map((m) => m[1]);
assert.ok(ids.length >= 15, `expected many DOM ids wired, got ${ids.length}`);
for (const id of new Set(ids)) {
  assert.ok(html.includes(`id="${id}"`), `index.html missing id="${id}" referenced by game.js`);
}
const scriptOrder = ["levels.js", "audio.js", "game.js"].map((f) => html.indexOf(f));
assert.ok(scriptOrder.every((i) => i >= 0), "all scripts must be included");
assert.ok(
  scriptOrder[0] < scriptOrder[1] && scriptOrder[1] < scriptOrder[2],
  "script load order must be levels -> audio -> game",
);
assert.ok(html.includes('id="gameCanvas"'), "canvas present");
assert.ok(html.includes('data-dir="up"'), "mobile D-pad present");
assert.ok(audioJs.includes("startMusic"), "audio engine has music");
assert.ok(audioJs.includes("pickup"), "audio engine has pickup sfx");
assert.ok(gameJs.includes("hurtPlayer") || gameJs.includes("lives -= 1"), "lives system present");
console.log(`ok - HTML wiring (${new Set(ids).size} unique ids)`);

console.log("\nAll validation checks passed.");
