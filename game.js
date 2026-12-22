// Kampus Maze Pixel game engine.
(function () {
  "use strict";

  const TILE = 32;
  const LEVELS_DATA = globalThis.LEVELS || [];
  const SoundEngineClass = globalThis.SoundEngine;

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  const els = {
    levelLabel: document.getElementById("levelLabel"),
    hearts: document.getElementById("hearts"),
    itemLabelHud: document.getElementById("itemLabelHud"),
    itemLabel: document.getElementById("itemLabel"),
    scoreLabel: document.getElementById("scoreLabel"),
    pauseBtn: document.getElementById("pauseBtn"),
    muteBtn: document.getElementById("muteBtn"),
    volumeInput: document.getElementById("volumeInput"),
    menuScreen: document.getElementById("menuScreen"),
    pauseScreen: document.getElementById("pauseScreen"),
    levelCompleteScreen: document.getElementById("levelCompleteScreen"),
    gameOverScreen: document.getElementById("gameOverScreen"),
    victoryScreen: document.getElementById("victoryScreen"),
    levelCompleteText: document.getElementById("levelCompleteText"),
    gameOverText: document.getElementById("gameOverText"),
    victoryText: document.getElementById("victoryText"),
  };

  const overlays = [
    els.menuScreen,
    els.pauseScreen,
    els.levelCompleteScreen,
    els.gameOverScreen,
    els.victoryScreen,
  ];

  const sound = SoundEngineClass ? new SoundEngineClass() : null;

  const STATE = { MENU: "menu", PLAYING: "playing", PAUSED: "paused", COMPLETE: "complete", GAME_OVER: "gameOver", VICTORY: "victory" };

  let state = STATE.MENU;
  let levelIndex = 0;
  let level = null;
  let grid = [];
  let cols = 0;
  let rows = 0;
  let player = null;
  let enemies = [];
  let pickups = [];
  let exit = null;
  let exitUnlocked = false;

  let score = 0;
  let lives = 3;
  let collected = 0;
  let totalItems = 0;
  let elapsed = 0;
  let totalElapsed = 0;
  let levelStartScore = 0;
  let lastLevelBonus = 0;

  let invulnerable = 0;
  let shake = 0;
  let animTime = 0;
  let message = "";
  let messageUntil = 0;

  const keys = new Set();
  const pressedDirs = new Set();

  function showOverlay(screen) {
    overlays.forEach((el) => {
      if (el) el.hidden = el !== screen;
    });
    if (screen) {
      const btn = screen.querySelector(".primary-btn");
      if (btn) btn.focus({ preventScroll: true });
    }
  }

  function setMessage(text, seconds = 2.4) {
    message = text;
    messageUntil = animTime + seconds;
  }

  function tileAt(col, row) {
    if (col < 0 || row < 0 || col >= cols || row >= rows) return "#";
    return grid[row][col];
  }

  function isExitTile(col, row) {
    return exit && exit.col === col && exit.row === row;
  }

  function isSolidForPlayer(col, row) {
    if (tileAt(col, row) === "#") return true;
    if (isExitTile(col, row) && !exitUnlocked) return true;
    return false;
  }

  function isSolidForEnemy(col, row) {
    if (tileAt(col, row) === "#") return true;
    if (isExitTile(col, row)) return true;
    return false;
  }

  function updateHUD() {
    if (!level) return;
    els.levelLabel.textContent = `${levelIndex + 1}/${LEVELS_DATA.length} — ${level.name}`;
    els.itemLabelHud.textContent = level.itemLabel;
    els.itemLabel.textContent = `${collected}/${totalItems}`;
    els.scoreLabel.textContent = String(score);

    // Rebuild hearts safely with DOM nodes.
    els.hearts.textContent = "";
    const shown = Math.max(lives, 0);
    const maxShown = Math.max(3, shown);
    for (let i = 0; i < maxShown; i++) {
      const span = document.createElement("span");
      if (i < shown) {
        span.textContent = "♥";
      } else {
        span.textContent = "♥";
        span.className = "empty";
      }
      els.hearts.appendChild(span);
    }
    els.hearts.setAttribute("aria-label", `${shown} nyawa`);
  }

  function updateMuteButton() {
    if (!sound) return;
    const silent = sound.effectiveVolume() === 0;
    els.muteBtn.textContent = silent ? "🔇" : "🔊";
    els.muteBtn.setAttribute("aria-pressed", String(silent));
    els.muteBtn.setAttribute("aria-label", silent ? "Suara dimatikan, nyalakan suara" : "Bisukan suara");
  }

  function handleMuteToggle() {
    if (!sound) return;
    sound.unlock();
    if (sound.volume === 0) {
      // Avoid the volume-0 trap: unmuting restores a sensible default volume.
      sound.setVolume(0.5);
      els.volumeInput.value = "50";
      sound.setMuted(false);
    } else {
      sound.toggleMute();
    }
    updateMuteButton();
  }

  function loadLevel(index) {
    levelIndex = index;
    level = LEVELS_DATA[index];
    if (!level) return;

    const map = level.map;
    rows = map.length;
    cols = map[0].length;
    canvas.width = cols * TILE;
    canvas.height = rows * TILE;

    grid = [];
    enemies = [];
    pickups = [];
    exit = null;
    exitUnlocked = false;
    collected = 0;
    elapsed = 0;
    invulnerable = 0;
    shake = 0;
    player = { x: TILE * 1.5, y: TILE * 1.5, speed: 148, walkPhase: 0, moving: false, facing: 1 };

    for (let row = 0; row < rows; row++) {
      const line = map[row];
      const gridRow = [];
      for (let col = 0; col < cols; col++) {
        const ch = line[col];
        const cx = col * TILE + TILE / 2;
        const cy = row * TILE + TILE / 2;
        if (ch === "#") {
          gridRow.push("#");
        } else {
          gridRow.push(".");
          if (ch === "P") {
            player.x = cx;
            player.y = cy;
          } else if (ch === "X") {
            exit = { col, row, x: cx, y: cy };
          } else if (ch === "o") {
            pickups.push({ kind: "item", col, row, x: cx, y: cy, taken: false, phase: Math.random() * Math.PI * 2 });
          } else if (ch === "+") {
            pickups.push({ kind: "heart", col, row, x: cx, y: cy, taken: false, phase: Math.random() * Math.PI * 2 });
          } else if (ch === "T" || ch === "D") {
            const isDeadline = ch === "D";
            enemies.push({
              type: isDeadline ? "deadline" : "tugas",
              tileX: col,
              tileY: row,
              x: cx,
              y: cy,
              dirX: 0,
              dirY: 0,
              speed: isDeadline ? 82 + index * 9 : 54 + index * 7,
              phase: Math.random() * Math.PI * 2,
            });
          }
        }
      }
      grid.push(gridRow);
    }

    totalItems = pickups.filter((p) => p.kind === "item").length;
    levelStartScore = score;
    updateHUD();
  }

  function startNewGame() {
    score = 0;
    lives = 3;
    totalElapsed = 0;
    loadLevel(0);
    if (!level) return;
    state = STATE.PLAYING;
    showOverlay(null);
    els.pauseBtn.textContent = "⏸";
    if (sound) {
      sound.unlock();
      sound.uiClick();
      sound.startMusic();
    }
    setMessage(`Level 1: ${level.name}`, 2.6);
    updateHUD();
  }

  function retryLevel() {
    score = levelStartScore;
    lives = 3;
    loadLevel(levelIndex);
    if (!level) return;
    state = STATE.PLAYING;
    showOverlay(null);
    els.pauseBtn.textContent = "⏸";
    if (sound) {
      sound.unlock();
      sound.uiClick();
      sound.startMusic();
    }
    setMessage(`Coba lagi: ${level.name}`, 2.2);
    updateHUD();
  }

  function goToMenu() {
    if (sound) {
      sound.stopMusic();
      sound.uiClick();
    }
    score = 0;
    lives = 3;
    totalElapsed = 0;
    loadLevel(0);
    state = STATE.MENU;
    els.pauseBtn.textContent = "⏸";
    showOverlay(els.menuScreen);
    updateHUD();
  }

  function togglePause() {
    if (state === STATE.PLAYING) {
      state = STATE.PAUSED;
      showOverlay(els.pauseScreen);
      els.pauseBtn.textContent = "▶";
      if (sound) sound.stopMusic();
    } else if (state === STATE.PAUSED) {
      state = STATE.PLAYING;
      showOverlay(null);
      els.pauseBtn.textContent = "⏸";
      if (sound) {
        sound.unlock();
        sound.startMusic();
      }
    }
  }

  function gameOver() {
    state = STATE.GAME_OVER;
    if (sound) {
      sound.stopMusic();
      sound.gameOver();
    }
    els.gameOverText.textContent =
      `Nyawamu habis di ${level.name}. Skor akhir level ini ${score}. ` +
      `Kamu bisa mencoba lagi dari awal level dengan 3 nyawa baru.`;
    showOverlay(els.gameOverScreen);
    updateHUD();
  }

  function completeLevel() {
    const timeBonus = Math.max(0, 200 - Math.floor(elapsed) * 2);
    lastLevelBonus = lives * 100 + timeBonus;
    score += lastLevelBonus;
    totalElapsed += elapsed;

    if (sound) sound.stopMusic();

    if (levelIndex >= LEVELS_DATA.length - 1) {
      state = STATE.VICTORY;
      if (sound) sound.victory();
      els.victoryText.textContent =
        `Selamat! Kamu menyelesaikan ${LEVELS_DATA.length} gedung kampus dalam ` +
        `${Math.floor(totalElapsed)} detik dengan ${lives} nyawa tersisa. Skor akhir: ${score}. 🎓`;
      showOverlay(els.victoryScreen);
    } else {
      state = STATE.COMPLETE;
      if (sound) sound.levelComplete();
      els.levelCompleteText.textContent =
        `Kamu keluar dari ${level.name}. Bonus level +${lastLevelBonus} ` +
        `(nyawa ×100 + bonus waktu). Skor: ${score}. Berikutnya: ${LEVELS_DATA[levelIndex + 1].name}.`;
      showOverlay(els.levelCompleteScreen);
    }
    updateHUD();
  }

  function nextLevel() {
    if (levelIndex + 1 >= LEVELS_DATA.length) return;
    lives = 3; // fresh lives each new building; bonus already rewarded remaining lives
    loadLevel(levelIndex + 1);
    if (!level) return;
    state = STATE.PLAYING;
    showOverlay(null);
    if (sound) {
      sound.unlock();
      sound.uiClick();
      sound.startMusic();
    }
    setMessage(`Level ${levelIndex + 1}: ${level.name}`, 2.6);
    updateHUD();
  }

  function collidesAt(x, y) {
    const half = 10;
    const minCol = Math.floor((x - half) / TILE);
    const maxCol = Math.floor((x + half - 1) / TILE);
    const minRow = Math.floor((y - half) / TILE);
    const maxRow = Math.floor((y + half - 1) / TILE);
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        if (isSolidForPlayer(col, row)) return true;
      }
    }
    return false;
  }

  function tryMovePlayer(dx, dy) {
    if (dx !== 0 && !collidesAt(player.x + dx, player.y)) player.x += dx;
    if (dy !== 0 && !collidesAt(player.x, player.y + dy)) player.y += dy;
  }

  function shuffledDirs() {
    const dirs = [
      { x: 0, y: -1 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
      { x: 1, y: 0 },
    ];
    for (let i = dirs.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
    }
    return dirs;
  }

  function chooseNextEnemyTile(enemy) {
    const candidates = shuffledDirs().filter((d) => !isSolidForEnemy(enemy.tileX + d.x, enemy.tileY + d.y));
    if (candidates.length === 0) return;
    const nonReverse = candidates.filter((d) => !(d.x === -enemy.dirX && d.y === -enemy.dirY));
    const pool = enemy.dirX === 0 && enemy.dirY === 0 ? candidates : nonReverse.length ? nonReverse : candidates;
    const dir = pool[0];
    enemy.dirX = dir.x;
    enemy.dirY = dir.y;
    enemy.tileX += dir.x;
    enemy.tileY += dir.y;
  }

  function updateEnemy(enemy, dt) {
    let remaining = enemy.speed * dt;
    let guard = 0;
    while (remaining > 0 && guard++ < 12) {
      const tx = enemy.tileX * TILE + TILE / 2;
      const ty = enemy.tileY * TILE + TILE / 2;
      const dx = tx - enemy.x;
      const dy = ty - enemy.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.5) {
        enemy.x = tx;
        enemy.y = ty;
        chooseNextEnemyTile(enemy);
        continue;
      }
      const step = Math.min(remaining, dist);
      enemy.x += (dx / dist) * step;
      enemy.y += (dy / dist) * step;
      remaining -= step;
      if (step >= dist - 0.001) {
        enemy.x = tx;
        enemy.y = ty;
        chooseNextEnemyTile(enemy);
      }
    }
    enemy.phase += dt * 8;
  }

  function hurtPlayer(enemy) {
    lives -= 1;
    shake = 7;
    invulnerable = 1.6;
    if (sound) sound.hurt();

    // Small knockback away from the enemy, respecting walls.
    const dx = player.x - enemy.x;
    const dy = player.y - enemy.y;
    if (Math.abs(dx) > Math.abs(dy)) tryMovePlayer(Math.sign(dx) * 18, 0);
    else tryMovePlayer(0, Math.sign(dy) * 18);

    updateHUD();
    if (lives <= 0) {
      gameOver();
    } else {
      setMessage(`Aduh! Kena ${enemy.type === "deadline" ? "deadline" : "tugas"}! Nyawa -1`, 1.8);
    }
  }

  function checkPickups() {
    for (const pickup of pickups) {
      if (pickup.taken) continue;
      if (Math.hypot(player.x - pickup.x, player.y - pickup.y) > 23) continue;
      pickup.taken = true;
      if (pickup.kind === "heart") {
        if (lives < 3) {
          lives += 1;
          if (sound) sound.heart();
          setMessage("+1 Nyawa!", 1.6);
        } else {
          score += 150;
          if (sound) sound.pickup(3);
          setMessage("+150 poin (nyawa penuh)", 1.6);
        }
      } else {
        collected += 1;
        score += 100;
        if (sound) sound.pickup(collected);
        if (collected >= totalItems && !exitUnlocked) {
          exitUnlocked = true;
          if (sound) sound.doorUnlock();
          setMessage(`${level.exitLabel} terbuka! Pergi ke pintu keluar.`, 2.6);
        } else {
          setMessage(`${level.itemLabel}: ${collected}/${totalItems} (+100)`, 1.4);
        }
      }
      updateHUD();
    }
  }

  function getMoveVector() {
    let x = 0;
    let y = 0;
    if (keys.has("ArrowLeft") || keys.has("KeyA")) x -= 1;
    if (keys.has("ArrowRight") || keys.has("KeyD")) x += 1;
    if (keys.has("ArrowUp") || keys.has("KeyW")) y -= 1;
    if (keys.has("ArrowDown") || keys.has("KeyS")) y += 1;
    if (pressedDirs.has("left")) x -= 1;
    if (pressedDirs.has("right")) x += 1;
    if (pressedDirs.has("up")) y -= 1;
    if (pressedDirs.has("down")) y += 1;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  function update(dt) {
    if (state !== STATE.PLAYING || !level || !player) return;

    elapsed += dt;
    invulnerable = Math.max(0, invulnerable - dt);
    shake = Math.max(0, shake - dt * 14);

    const move = getMoveVector();
    player.moving = move.x !== 0 || move.y !== 0;
    if (player.moving) {
      player.walkPhase += dt * 11;
      if (move.x < 0) player.facing = -1;
      if (move.x > 0) player.facing = 1;
      tryMovePlayer(move.x * player.speed * dt, move.y * player.speed * dt);
    }

    for (const enemy of enemies) updateEnemy(enemy, dt);

    checkPickups();

    if (exitUnlocked && exit) {
      const playerCol = Math.floor(player.x / TILE);
      const playerRow = Math.floor(player.y / TILE);
      if (playerCol === exit.col && playerRow === exit.row) {
        completeLevel();
        return;
      }
    }

    if (invulnerable <= 0) {
      for (const enemy of enemies) {
        if (Math.hypot(player.x - enemy.x, player.y - enemy.y) < 24) {
          hurtPlayer(enemy);
          break;
        }
      }
    }
  }

  // ---------- Drawing helpers ----------
  function hash2(a, b) {
    let h = (a * 73856093) ^ (b * 19349663) ^ ((a + b) * 83492791);
    h = (h ^ (h >> 13)) >>> 0;
    return h % 100;
  }

  function drawTiles() {
    const theme = level.theme;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = col * TILE;
        const y = row * TILE;
        if (grid[row][col] === "#") {
          ctx.fillStyle = theme.wall;
          ctx.fillRect(x, y, TILE, TILE);
          ctx.fillStyle = theme.wallLight;
          ctx.fillRect(x, y, TILE, 5);
          ctx.fillStyle = theme.wallDark;
          ctx.fillRect(x, y + TILE - 5, TILE, 5);
          ctx.fillRect(x, y, 4, TILE);
          // Brick mortar lines give a chunky pixel feel.
          ctx.fillStyle = theme.wallDark;
          const offset = (row % 2 === 0) ? 8 : 20;
          ctx.fillRect(x + offset, y + 5, 3, TILE - 10);
          ctx.fillRect(x + 3, y + 16, TILE - 6, 3);
        } else {
          ctx.fillStyle = (col + row) % 2 === 0 ? theme.floorA : theme.floorB;
          ctx.fillRect(x, y, TILE, TILE);
          if (hash2(col, row) < 18) {
            ctx.fillStyle = "rgba(60,50,20,0.16)";
            ctx.fillRect(x + 6 + (hash2(row, col) % 16), y + 7 + (hash2(col * 3, row) % 16), 4, 3);
          }
        }
      }
    }
  }

  function drawExit() {
    if (!exit) return;
    const x = exit.col * TILE;
    const y = exit.row * TILE;
    const theme = level.theme;
    const pulse = 0.5 + Math.sin(animTime * 4) * 0.5;

    ctx.fillStyle = "#191225";
    ctx.fillRect(x + 3, y + 2, TILE - 6, TILE - 2);

    if (exitUnlocked) {
      ctx.fillStyle = `rgba(255, 210, 63, ${0.25 + pulse * 0.18})`;
      ctx.fillRect(x - 2, y - 2, TILE + 4, TILE + 4);
      ctx.fillStyle = "#fff3ae";
      ctx.fillRect(x + 7, y + 5, TILE - 14, TILE - 5);
      ctx.fillStyle = "#2f9e44";
      ctx.fillRect(x + 10, y + 10, 4, 14);
      ctx.fillRect(x + 18, y + 10, 4, 14);
      ctx.fillRect(x + 14, y + 14, 4, 4);
    } else {
      ctx.fillStyle = "#8a6844";
      ctx.fillRect(x + 6, y + 4, TILE - 12, TILE - 4);
      ctx.fillStyle = "#6e5234";
      ctx.fillRect(x + 12, y + 4, 3, TILE - 4);
      ctx.fillRect(x + 20, y + 4, 3, TILE - 4);
      // Chain
      ctx.fillStyle = "#d9dee8";
      for (let i = 0; i < 5; i++) ctx.fillRect(x + 7 + i * 5, y + 15 + i * 2, 4, 3);
      // Lock
      ctx.fillStyle = "#ffd23f";
      ctx.fillRect(x + 13, y + 15, 7, 7);
      ctx.fillStyle = "#191225";
      ctx.fillRect(x + 15, y + 18, 3, 3);
    }

    // Label plate above the door.
    ctx.font = "bold 6px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const labelW = Math.min(TILE - 2, ctx.measureText(level.exitLabel).width + 6);
    ctx.fillStyle = exitUnlocked ? "#2f9e44" : "#4a2430";
    ctx.fillRect(x + TILE / 2 - labelW / 2, y + 2, labelW, 9);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(level.exitLabel, x + TILE / 2, y + 3);

    ctx.fillStyle = theme.accent;
    ctx.fillRect(x, y, TILE, 2);
  }

  function drawPickup(pickup) {
    if (pickup.taken) return;
    const bob = Math.sin(animTime * 3 + pickup.phase) * 2;
    ctx.save();
    ctx.translate(pickup.x, pickup.y + bob);

    if (pickup.kind === "heart") {
      ctx.fillStyle = "rgba(255,89,100,0.25)";
      ctx.fillRect(-11, -11, 22, 22);
      ctx.fillStyle = "#ff2e4d";
      ctx.fillRect(-8, -6, 6, 6);
      ctx.fillRect(2, -6, 6, 6);
      ctx.fillRect(-8, -2, 16, 5);
      ctx.fillRect(-5, 3, 10, 4);
      ctx.fillRect(-2, 7, 4, 3);
      ctx.fillStyle = "#ffd6dd";
      ctx.fillRect(-6, -4, 3, 3);
    } else {
      // Folder / assignment bundle.
      ctx.fillStyle = "rgba(255,210,63,0.28)";
      ctx.fillRect(-12, -10, 24, 21);
      ctx.fillStyle = "#c98a3d";
      ctx.fillRect(-10, -5, 20, 14);
      ctx.fillRect(-10, -9, 8, 4);
      ctx.fillStyle = "#fff8e7";
      ctx.fillRect(-7, -7, 14, 14);
      ctx.fillStyle = "#8aa0c8";
      ctx.fillRect(-4, -3, 8, 2);
      ctx.fillRect(-4, 1, 8, 2);
      ctx.fillStyle = "#d93b3b";
      ctx.fillRect(-4, 5, 8, 2);
    }
    ctx.restore();
  }

  function drawPlayerSprite() {
    const bob = player.moving ? Math.abs(Math.sin(player.walkPhase)) * 2 : Math.sin(animTime * 2) * 0.7;
    const blink = invulnerable > 0 && Math.floor(animTime * 14) % 2 === 0;
    ctx.save();
    ctx.translate(player.x, player.y - bob);
    if (blink) ctx.globalAlpha = 0.35;

    const U = 2; // one sprite pixel = 2 canvas pixels (16x16 sprite in a 32px tile)
    const r = (x, y, w, h, color) => {
      ctx.fillStyle = color;
      ctx.fillRect((x - 8) * U, (y - 8) * U, w * U, h * U);
    };

    // Backpack behind the body.
    if (player.facing >= 0) r(1, 6, 3, 6, "#d93b3b");
    else r(12, 6, 3, 6, "#d93b3b");
    r(player.facing >= 0 ? 2 : 13, 7, 1, 2, "#ffd23f");

    // Legs + shoes (alternates while walking).
    const frame = Math.floor(player.walkPhase / 2) % 2;
    r(4, 11, 3, frame === 0 ? 4 : 3, "#26324d");
    r(9, 11, 3, frame === 0 ? 3 : 4, "#26324d");
    r(4, 14, 3, 1, "#141414");
    r(9, 14, 3, 1, "#141414");

    // Body / shirt + arms.
    r(3, 7, 10, 4, "#246bff");
    r(7, 7, 2, 4, "#ffd23f");
    r(2, 7, 1, 4, "#246bff");
    r(13, 7, 1, 4, "#246bff");
    r(2, 11, 1, 1, "#f2c191");
    r(13, 11, 1, 1, "#f2c191");

    // Head.
    r(4, 3, 8, 4, "#f2c191");
    r(3, 2, 10, 2, "#4a2c14");
    r(3, 4, 1, 3, "#4a2c14");
    r(12, 4, 1, 3, "#4a2c14");
    r(5, 5, 1, 1, "#191225");
    r(10, 5, 1, 1, "#191225");
    r(7, 6, 2, 1, "#b96a4a");

    ctx.restore();
  }

  function drawEnemySprite(enemy) {
    ctx.save();
    ctx.translate(enemy.x, enemy.y + Math.sin(enemy.phase) * 1.6);
    ctx.rotate(Math.sin(enemy.phase * 0.8) * 0.1);

    // Soft shadow
    ctx.fillStyle = "rgba(0,0,0,0.2)";
    ctx.fillRect(-10, 11, 20, 4);

    if (enemy.type === "deadline") {
      // Alarm-clock monster.
      ctx.fillStyle = "#ffd23f";
      ctx.fillRect(-11, -13, 6, 5);
      ctx.fillRect(5, -13, 6, 5);
      ctx.fillStyle = "#d7263d";
      ctx.fillRect(-11, -9, 22, 21);
      ctx.fillStyle = "#fff8e7";
      ctx.beginPath();
      ctx.arc(0, 1, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#191225";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 1);
      ctx.lineTo(0, -6);
      ctx.moveTo(0, 1);
      ctx.lineTo(5, 4);
      ctx.stroke();
      ctx.fillStyle = "#191225";
      ctx.fillRect(-4, -3, 2, 2);
      ctx.fillRect(2, -3, 2, 2);
      ctx.fillStyle = "#d7263d";
      ctx.fillRect(-8, 12, 5, 3);
      ctx.fillRect(3, 12, 5, 3);
    } else {
      // Angry assignment-paper monster.
      ctx.fillStyle = "#f4f1e6";
      ctx.fillRect(-10, -13, 20, 26);
      ctx.fillStyle = "#d93b3b";
      ctx.fillRect(-10, -13, 20, 4);
      ctx.fillStyle = "#9aa7bd";
      ctx.fillRect(-6, -5, 12, 2);
      ctx.fillRect(-6, -1, 12, 2);
      ctx.fillRect(-6, 3, 8, 2);
      ctx.fillStyle = "#191225";
      ctx.fillRect(-6, -8, 3, 3);
      ctx.fillRect(3, -8, 3, 3);
      ctx.fillRect(-4, 7, 2, 2);
      ctx.fillRect(-1, 9, 2, 2);
      ctx.fillRect(2, 7, 2, 2);
      ctx.fillStyle = "rgba(217,59,59,0.85)";
      ctx.fillRect(2, 10, 6, 3);
      // Fluttering paper edges.
      ctx.fillStyle = "#f4f1e6";
      ctx.fillRect(-13, -3, 3, 8);
      ctx.fillRect(10, -6, 3, 8);
    }
    ctx.restore();
  }

  function drawMessage() {
    if (!message || animTime > messageUntil || state !== STATE.PLAYING) return;
    ctx.font = "bold 11px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const w = Math.min(canvas.width - 16, ctx.measureText(message).width + 22);
    const x = canvas.width / 2 - w / 2;
    ctx.fillStyle = "rgba(10,14,32,0.88)";
    ctx.fillRect(x, 8, w, 24);
    ctx.fillStyle = "#ffd23f";
    ctx.fillRect(x, 8, w, 3);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(message, canvas.width / 2, 21);
  }

  function draw() {
    if (!level || !player) return;
    ctx.save();
    if (shake > 0) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }
    drawTiles();
    drawExit();
    for (const pickup of pickups) drawPickup(pickup);
    for (const enemy of enemies) drawEnemySprite(enemy);
    drawPlayerSprite();
    ctx.restore();
    drawMessage();
  }

  let lastTimestamp = performance.now();
  function loop(timestamp) {
    const dt = Math.min((timestamp - lastTimestamp) / 1000, 0.05);
    lastTimestamp = timestamp;
    animTime += dt;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  // ---------- Input ----------
  const MOVE_CODES = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "KeyA", "KeyD", "KeyW", "KeyS", "Space"];

  window.addEventListener("keydown", (event) => {
    const targetTag = event.target && event.target.tagName;
    if (targetTag === "INPUT") return;

    if (MOVE_CODES.includes(event.code)) {
      if (
        state === STATE.PLAYING ||
        (event.code.startsWith("Arrow") && targetTag !== "BUTTON") ||
        (event.code === "Space" && targetTag !== "BUTTON")
      ) {
        event.preventDefault();
      }
    }
    keys.add(event.code);

    if (event.repeat) return;

    if (event.code === "KeyP" || event.code === "Escape") {
      if (state === STATE.PLAYING || state === STATE.PAUSED) togglePause();
    }
    if (event.code === "KeyM" && sound) {
      handleMuteToggle();
    }
    if ((event.code === "Enter" || event.code === "Space") && targetTag !== "BUTTON") {
      if (state === STATE.MENU) startNewGame();
      else if (state === STATE.GAME_OVER) retryLevel();
      else if (state === STATE.VICTORY) startNewGame();
      else if (state === STATE.COMPLETE) nextLevel();
    }
  });

  window.addEventListener("keyup", (event) => {
    keys.delete(event.code);
  });

  window.addEventListener("blur", () => {
    keys.clear();
    pressedDirs.clear();
    document.querySelectorAll("[data-dir].active").forEach((btn) => btn.classList.remove("active"));
    if (state === STATE.PLAYING) togglePause();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state === STATE.PLAYING) togglePause();
  });

  document.querySelectorAll("[data-dir]").forEach((btn) => {
    const dir = btn.getAttribute("data-dir");
    const press = (event) => {
      event.preventDefault();
      pressedDirs.add(dir);
      btn.classList.add("active");
      try { btn.setPointerCapture(event.pointerId); } catch (e) { /* older browsers */ }
    };
    const release = () => {
      pressedDirs.delete(dir);
      btn.classList.remove("active");
    };
    btn.addEventListener("pointerdown", press);
    btn.addEventListener("pointerup", release);
    btn.addEventListener("pointercancel", release);
    btn.addEventListener("lostpointercapture", release);
    btn.addEventListener("contextmenu", (event) => event.preventDefault());
  });

  // ---------- UI wiring ----------
  document.getElementById("startBtn").addEventListener("click", startNewGame);
  document.getElementById("playAgainBtn").addEventListener("click", startNewGame);
  document.getElementById("retryBtn").addEventListener("click", retryLevel);
  document.getElementById("restartFromPauseBtn").addEventListener("click", retryLevel);
  document.getElementById("nextLevelBtn").addEventListener("click", nextLevel);
  document.getElementById("resumeBtn").addEventListener("click", togglePause);
  document.getElementById("menuFromGameOverBtn").addEventListener("click", goToMenu);
  document.getElementById("menuFromVictoryBtn").addEventListener("click", goToMenu);
  els.pauseBtn.addEventListener("click", togglePause);

  els.muteBtn.addEventListener("click", handleMuteToggle);

  els.volumeInput.addEventListener("input", (event) => {
    if (!sound) return;
    const value = Number(event.target.value) / 100;
    sound.unlock();
    sound.setVolume(value);
    if (value > 0 && sound.muted) sound.setMuted(false);
    updateMuteButton();
  });

  // ---------- Init ----------
  if (LEVELS_DATA.length === 0) {
    els.levelLabel.textContent = "Data level tidak ditemukan";
  } else {
    if (sound) {
      sound.setVolume(Number(els.volumeInput.value) / 100 || 0.5);
      updateMuteButton();
    }
    loadLevel(0);
    showOverlay(els.menuScreen);
    updateHUD();
  }
  requestAnimationFrame(loop);
})();
