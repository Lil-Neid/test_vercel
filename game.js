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
  let boss = null;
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
    boss = null;
    pickups = [];
    exit = null;
    exitUnlocked = false;
    collected = 0;
    elapsed = 0;
    invulnerable = 0;
    shake = 0;
    player = { x: TILE * 1.5, y: TILE * 1.5, speed: 148, walkPhase: 0, moving: false, facing: 1, prevTileChar: "" };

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
          // Keep the original char so themed floor/effect tiles can be rendered.
          gridRow.push(ch);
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
          } else if (ch === "Q") {
            boss = {
              type: "dosen",
              isBoss: true,
              tileX: col,
              tileY: row,
              x: cx,
              y: cy,
              dirX: 0,
              dirY: 0,
              patrolSpeed: 62 + index * 6,
              chaseSpeed: 104 + index * 5,
              speed: 62 + index * 6,
              phase: Math.random() * Math.PI * 2,
              state: "patrol",
              lastSeen: null,
              searchTimer: 0,
              searchAge: 0,
              loseTimer: 0,
              noiseCooldown: 0,
              repathTimer: 0,
              path: [],
            };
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
      const nextData = LEVELS_DATA[levelIndex + 1];
      const nextBossName =
        (nextData.theme && nextData.theme.boss && nextData.theme.boss.name) || "Dosen";
      els.levelCompleteText.textContent =
        `Kamu keluar dari ${level.name}. Bonus level +${lastLevelBonus} ` +
        `(nyawa ×100 + bonus waktu). Skor: ${score}. Berikutnya: ${nextData.name} — ` +
        `${nextData.theme.effectHint || ""} Dosen bos: ${nextBossName}.`;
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

  function tileCharAt(col, row) {
    if (col < 0 || row < 0 || col >= cols || row >= rows) return "#";
    return grid[row][col];
  }

  function speedMultiplierForChar(ch, isBoss) {
    if (ch === "%") return 0.7; // tall grass slows everyone
    if (ch === "b") return 0.65; // classroom chair rows slow everyone
    if (ch === "s") return 1.35; // slippery spill speeds everyone up
    if (ch === "R") return isBoss ? 1.1 : 1.2; // red carpet: fast but exposed
    return 1;
  }

  function findPathTiles(start, target) {
    if (!target) return [];
    const keyOf = (x, y) => `${x},${y}`;
    const targetKey = keyOf(target.x, target.y);
    const prev = new Map([[keyOf(start.x, start.y), null]]);
    const queue = [{ x: start.x, y: start.y }];
    while (queue.length) {
      const cur = queue.shift();
      if (keyOf(cur.x, cur.y) === targetKey) break;
      for (const d of [{ x: 0, y: -1 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 1, y: 0 }]) {
        const nx = cur.x + d.x;
        const ny = cur.y + d.y;
        const key = keyOf(nx, ny);
        if (prev.has(key)) continue;
        const isTarget = nx === target.x && ny === target.y;
        if (isSolidForEnemy(nx, ny) && !isTarget) continue;
        prev.set(key, cur);
        queue.push({ x: nx, y: ny });
      }
    }
    if (!prev.has(targetKey)) return [];
    const path = [];
    let cur = { x: target.x, y: target.y };
    let guard = 0;
    while (cur && !(cur.x === start.x && cur.y === start.y) && guard++ < 1000) {
      path.unshift(cur);
      cur = prev.get(keyOf(cur.x, cur.y));
    }
    return path;
  }

  function hasLineOfSight(a, b) {
    // Grid traversal (Amanatides-Woo DDA) between tile centers. A diagonal step
    // through a shared corner is blocked if either side tile is a wall, so the
    // lecturer cannot see through diagonal wall corners.
    if (a.x === b.x && a.y === b.y) return true;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    let tMaxX = dx !== 0 ? 0.5 / Math.abs(dx) : Infinity;
    let tMaxY = dy !== 0 ? 0.5 / Math.abs(dy) : Infinity;
    let x = a.x;
    let y = a.y;
    const maxSteps = Math.abs(dx) + Math.abs(dy) + 2;
    for (let i = 0; i < maxSteps; i++) {
      if (tMaxX < tMaxY) {
        x += stepX;
        tMaxX += tDeltaX;
        if (tileCharAt(x, y) === "#") return false;
      } else if (tMaxY < tMaxX) {
        y += stepY;
        tMaxY += tDeltaY;
        if (tileCharAt(x, y) === "#") return false;
      } else {
        // Diagonal corner crossing: blocked if either side tile is a wall.
        if (tileCharAt(x + stepX, y) === "#" || tileCharAt(x, y + stepY) === "#") return false;
        x += stepX;
        y += stepY;
        tMaxX += tDeltaX;
        tMaxY += tDeltaY;
        if (tileCharAt(x, y) === "#") return false;
      }
      if (x === b.x && y === b.y) return true;
    }
    return tileCharAt(b.x, b.y) !== "#";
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

  function chooseBossNextTile(entity) {
    if ((entity.state === "chase" || entity.state === "search") && entity.path && entity.path.length) {
      const next = entity.path.shift();
      const stepDist = Math.abs(next.x - entity.tileX) + Math.abs(next.y - entity.tileY);
      if (stepDist !== 1) {
        // Stale path (e.g. computed from a neighbouring tile): discard and wander.
        entity.path = [];
        chooseNextEnemyTile(entity);
        return;
      }
      entity.dirX = next.x - entity.tileX;
      entity.dirY = next.y - entity.tileY;
      entity.tileX = next.x;
      entity.tileY = next.y;
      return;
    }
    if (
      entity.state === "search" &&
      entity.lastSeen &&
      entity.tileX === entity.lastSeen.x &&
      entity.tileY === entity.lastSeen.y
    ) {
      // Wait at the last seen tile while the search timer runs down.
      entity.dirX = 0;
      entity.dirY = 0;
      return;
    }
    chooseNextEnemyTile(entity);
  }

  function updateEnemy(enemy, dt) {
    const curCol = Math.floor(enemy.x / TILE);
    const curRow = Math.floor(enemy.y / TILE);
    const mult = speedMultiplierForChar(tileCharAt(curCol, curRow), enemy.isBoss);
    let remaining = enemy.speed * mult * dt;
    let moved = 0;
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
        if (enemy.isBoss) chooseBossNextTile(enemy);
        else chooseNextEnemyTile(enemy);
        // Boss waiting at the last-seen tile: stop instead of spinning.
        if (enemy.isBoss && enemy.state === "search" && enemy.dirX === 0 && enemy.dirY === 0) break;
        continue;
      }
      const step = Math.min(remaining, dist);
      enemy.x += (dx / dist) * step;
      enemy.y += (dy / dist) * step;
      moved += step;
      remaining -= step;
      if (step >= dist - 0.001) {
        enemy.x = tx;
        enemy.y = ty;
        if (enemy.isBoss) chooseBossNextTile(enemy);
        else chooseNextEnemyTile(enemy);
        if (enemy.isBoss && enemy.state === "search" && enemy.dirX === 0 && enemy.dirY === 0) break;
      }
    }
    if (moved > 0) enemy.phase += dt * 8;
  }

  function bossInfoName() {
    return (level && level.theme && level.theme.boss && level.theme.boss.name) || "Dosen";
  }

  function updateBoss(dt) {
    if (!boss || !player) return;
    // Logical boss tile (movement target) is the pathfinding source, so BFS
    // steps always start adjacent to the boss's current target tile.
    const bTile = { x: boss.tileX, y: boss.tileY };
    const pTile = { x: Math.floor(player.x / TILE), y: Math.floor(player.y / TILE) };
    const distTiles = Math.hypot(player.x - boss.x, player.y - boss.y) / TILE;
    const pChar = tileCharAt(pTile.x, pTile.y);
    const hiddenGrass = pChar === "%";
    const silent = pChar === "r";
    // Board spotlight (w) and red carpet (R) extend sight range, not hearing.
    const sightRange = pChar === "w" || pChar === "R" ? 10.4 : 9;
    const proxRadius = 1.7; // hearing nearby footsteps around corners

    const los = hasLineOfSight(bTile, pTile);
    const canSee = los && distTiles <= sightRange && !(hiddenGrass && distTiles > 1.6);
    // Same-tile contact always alerts; otherwise proximity hearing respects
    // silent carpet and tall-grass concealment.
    const detected =
      distTiles <= 0.8 ||
      canSee ||
      (distTiles <= proxRadius && !hiddenGrass && !silent);

    if (detected) {
      boss.loseTimer = 0;
      if (boss.state !== "chase") {
        if (sound && sound.alert) sound.alert();
        setMessage(`${bossInfoName()} melihatmu! Kabur!`, 1.8);
      }
      boss.state = "chase";
      boss.lastSeen = { x: pTile.x, y: pTile.y };
    } else if (boss.state === "chase") {
      // Hysteresis: only give up the chase after a short grace period.
      boss.loseTimer = (boss.loseTimer || 0) + dt;
      if (boss.loseTimer > 0.45) {
        boss.state = "search";
        boss.searchTimer = 2.8;
        boss.searchAge = 0;
        boss.repathTimer = 0;
      }
    }

    boss.repathTimer -= dt;
    if (boss.state === "chase" && boss.repathTimer <= 0) {
      boss.path = findPathTiles(bTile, boss.lastSeen || pTile);
      boss.repathTimer = 0.35;
    } else if (boss.state === "search") {
      boss.searchAge = (boss.searchAge || 0) + dt;
      if (boss.repathTimer <= 0 && boss.lastSeen) {
        boss.path = findPathTiles(bTile, boss.lastSeen);
        boss.repathTimer = 0.5;
      }
      const atLastSeen =
        boss.lastSeen &&
        bTile.x === boss.lastSeen.x &&
        bTile.y === boss.lastSeen.y &&
        Math.hypot(
          boss.x - (boss.lastSeen.x * TILE + TILE / 2),
          boss.y - (boss.lastSeen.y * TILE + TILE / 2),
        ) < 3;
      if (atLastSeen) {
        boss.searchTimer -= dt;
        if (boss.searchTimer <= 0) {
          boss.state = "patrol";
          boss.lastSeen = null;
          boss.path = [];
        }
      } else if (boss.searchAge > 6) {
        // Failsafe: unreachable last-seen tile must not trap the boss in search.
        boss.state = "patrol";
        boss.lastSeen = null;
        boss.path = [];
      }
    }

    boss.speed =
      boss.state === "chase" ? boss.chaseSpeed : boss.state === "search" ? boss.patrolSpeed * 1.3 : boss.patrolSpeed;
  }

  function checkNoiseTiles(dt) {
    if (!boss || !player) return;
    const pTile = { x: Math.floor(player.x / TILE), y: Math.floor(player.y / TILE) };
    const ch = tileCharAt(pTile.x, pTile.y);
    boss.noiseCooldown = Math.max(0, (boss.noiseCooldown || 0) - dt);
    // Re-evaluate periodically while standing on noisy books, not only on entry.
    if (ch === "n" && boss.noiseCooldown <= 0 && boss.state !== "chase") {
      boss.noiseCooldown = 1.5;
      const manhattan = Math.abs(boss.tileX - pTile.x) + Math.abs(boss.tileY - pTile.y);
      if (manhattan <= 4) {
        boss.state = "search";
        boss.lastSeen = { x: pTile.x, y: pTile.y };
        boss.searchTimer = 3;
        boss.searchAge = 0;
        boss.path = [];
        boss.repathTimer = 0;
        if (sound && sound.rustle) sound.rustle();
        setMessage("Buku jatuh berisik! Dosen menyelidik...", 1.8);
      }
    }
    player.prevTileChar = ch;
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
      const who =
        enemy.type === "dosen" ? bossInfoName() : enemy.type === "deadline" ? "deadline" : "tugas";
      setMessage(`Aduh! Kena ${who}! Nyawa -1`, 1.8);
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
      const pChar = tileCharAt(Math.floor(player.x / TILE), Math.floor(player.y / TILE));
      const speedMult = speedMultiplierForChar(pChar, false);
      tryMovePlayer(move.x * player.speed * speedMult * dt, move.y * player.speed * speedMult * dt);
    }

    checkNoiseTiles(dt);

    for (const enemy of enemies) updateEnemy(enemy, dt);
    if (boss) {
      updateBoss(dt);
      updateEnemy(boss, dt);
    }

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
      if (invulnerable <= 0 && boss && Math.hypot(player.x - boss.x, player.y - boss.y) < 24) {
        hurtPlayer(boss);
      }
    }
  }

  // ---------- Drawing helpers ----------
  function hash2(a, b) {
    let h = (a * 73856093) ^ (b * 19349663) ^ ((a + b) * 83492791);
    h = (h ^ (h >> 13)) >>> 0;
    return h % 100;
  }

  const BOOK_COLORS = ["#d93b3b", "#246bff", "#2f9e44", "#ffd23f", "#ff9f1c", "#8f7cc4", "#2ec4b6"];

  function drawWallTile(theme, x, y, col, row) {
    const style = theme.style || "bush";
    if (style === "bookshelf") {
      ctx.fillStyle = theme.wallDark;
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = "#241207";
      ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
      for (let shelf = 0; shelf < 2; shelf++) {
        const shelfY = y + 4 + shelf * 14;
        for (let i = 0; i < 6; i++) {
          const h = 7 + (hash2(col + i * 3, row + shelf * 5) % 3);
          ctx.fillStyle = BOOK_COLORS[hash2(col * 7 + i, row * 11 + shelf) % BOOK_COLORS.length];
          ctx.fillRect(x + 3 + i * 5, shelfY + (9 - h), 3, h);
        }
        ctx.fillStyle = theme.wall;
        ctx.fillRect(x + 2, shelfY + 9, TILE - 4, 2);
      }
      return;
    }
    if (style === "desk") {
      ctx.fillStyle = theme.wallDark;
      ctx.fillRect(x, y, TILE, TILE);
      // Desk row: wooden desktop, paper, and chair back.
      ctx.fillStyle = "#b08968";
      ctx.fillRect(x + 2, y + 8, TILE - 4, 10);
      ctx.fillStyle = "#8a6844";
      ctx.fillRect(x + 2, y + 16, TILE - 4, 3);
      ctx.fillStyle = "#fff8e7";
      ctx.fillRect(x + 7 + (hash2(col, row) % 8), y + 10, 9, 6);
      ctx.fillStyle = theme.accent;
      ctx.fillRect(x + 9 + (hash2(col, row) % 8), y + 12, 5, 2);
      ctx.fillStyle = theme.wall;
      ctx.fillRect(x + 4, y + 21, TILE - 8, 8);
      ctx.fillStyle = theme.wallLight;
      ctx.fillRect(x + 4, y + 21, TILE - 8, 3);
      return;
    }
    if (style === "stall") {
      ctx.fillStyle = theme.wallDark;
      ctx.fillRect(x, y, TILE, TILE);
      // Striped awning.
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i % 2 === 0 ? theme.accent : "#fff8e7";
        ctx.fillRect(x + i * 8, y + 2, 8, 8);
        ctx.fillRect(x + i * 8, y + 10, 8, 3);
      }
      // Counter with food.
      ctx.fillStyle = "#8a5a33";
      ctx.fillRect(x + 2, y + 18, TILE - 4, 11);
      ctx.fillStyle = "#e8c07a";
      ctx.beginPath();
      ctx.arc(x + 9 + (hash2(col, row) % 12), y + 17, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ff9f1c";
      ctx.beginPath();
      ctx.arc(x + 9 + (hash2(col, row) % 12), y + 16, 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    if (style === "aula") {
      ctx.fillStyle = theme.wallDark;
      ctx.fillRect(x, y, TILE, TILE);
      if (hash2(col, row) < 22) {
        ctx.fillStyle = theme.accent;
        ctx.fillRect(x + 2, y, 4, TILE);
        ctx.fillStyle = "#fff3ae";
        ctx.fillRect(x + 3, y, 2, TILE);
      }
      // Two rows of red auditorium chair backs with gold tops.
      for (let r = 0; r < 2; r++) {
        const cy = y + 6 + r * 14;
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = "#b01e2e";
          ctx.fillRect(x + 4 + i * 10, cy + 3, 7, 9);
          ctx.fillStyle = theme.accent;
          ctx.fillRect(x + 4 + i * 10, cy + 3, 7, 2);
        }
      }
      return;
    }
    // Default: garden bush/hedge wall.
    ctx.fillStyle = theme.wallDark;
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = theme.wall;
    ctx.fillRect(x + 2, y + 4, TILE - 4, TILE - 8);
    ctx.fillStyle = theme.wallLight;
    for (let i = 0; i < 5; i++) {
      const lx = x + 4 + (hash2(col * 3 + i, row) % 22);
      const ly = y + 5 + (hash2(col, row * 5 + i) % 20);
      ctx.fillRect(lx, ly, 6, 4);
    }
    if (hash2(col * 9, row * 4) < 30) {
      ctx.fillStyle = hash2(col, row * 13) < 50 ? "#ff8fab" : "#ffd23f";
      ctx.fillRect(x + 6 + (hash2(row, col) % 18), y + 6 + (hash2(col * 2, row) % 18), 3, 3);
    }
  }

  function drawFloorProp(theme, x, y, col, row) {
    if (hash2(col * 5, row * 7) >= 20) return;
    const ox = 6 + (hash2(col, row * 3) % 14);
    const oy = 8 + (hash2(col * 4, row) % 14);
    const style = theme.style || "bush";
    if (style === "bush") {
      ctx.fillStyle = "#5da24e";
      ctx.fillRect(x + ox, y + oy + 4, 2, 5);
      ctx.fillRect(x + ox + 4, y + oy + 2, 2, 7);
      ctx.fillRect(x + ox + 8, y + oy + 4, 2, 5);
      if (hash2(col, row * 17) < 45) {
        ctx.fillStyle = "#ff8fab";
        ctx.fillRect(x + ox + 3, y + oy, 3, 3);
      }
    } else if (style === "bookshelf") {
      ctx.fillStyle = "#fff8e7";
      ctx.fillRect(x + ox, y + oy, 7, 5);
      ctx.fillRect(x + ox + 7, y + oy, 7, 5);
      ctx.fillStyle = "#d93b3b";
      ctx.fillRect(x + ox + 6, y + oy, 2, 5);
    } else if (style === "desk") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x + ox, y + oy, 9, 6);
      ctx.fillStyle = "#246bff";
      ctx.fillRect(x + ox + 1, y + oy + 1, 7, 1);
      ctx.fillStyle = "#ffd23f";
      ctx.fillRect(x + ox + 10, y + oy + 2, 4, 2);
    } else if (style === "stall") {
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(x + ox + 4, y + oy + 4, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ff9f1c";
      ctx.beginPath();
      ctx.arc(x + ox + 4, y + oy + 3, 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (style === "aula") {
      ctx.fillStyle = theme.accent;
      ctx.fillRect(x + ox + 2, y + oy, 2, 7);
      ctx.fillRect(x + ox, y + oy + 2, 6, 2);
    }
  }

  function drawSpecialTile(ch, x, y, col, row) {
    if (ch === "%") {
      // Tall grass: hides the player, slows movement.
      ctx.fillStyle = "rgba(47,82,44,0.75)";
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = "#79a86f";
      for (let i = 0; i < 6; i++) {
        const gx = x + 3 + i * 5 + (hash2(col + i, row) % 2);
        const gh = 12 + (hash2(col * i + 3, row) % 10);
        ctx.fillRect(gx, y + TILE - gh, 2, gh);
      }
      ctx.fillStyle = "#ff8fab";
      ctx.fillRect(x + 8, y + 8, 3, 3);
      ctx.fillRect(x + 20, y + 16, 3, 3);
    } else if (ch === "r") {
      // Silent library carpet.
      ctx.fillStyle = "#6d28a8";
      ctx.fillRect(x + 2, y + 5, TILE - 4, TILE - 10);
      ctx.fillStyle = "#8b5cf6";
      ctx.fillRect(x + 5, y + 8, TILE - 10, TILE - 16);
      ctx.fillStyle = "#ffd23f";
      ctx.fillRect(x + 13, y + 13, 6, 6);
    } else if (ch === "n") {
      // Noisy pile of books.
      ctx.fillStyle = "#8b5a2b";
      ctx.fillRect(x + 6, y + 20, 20, 6);
      ctx.fillStyle = "#246bff";
      ctx.fillRect(x + 8, y + 14, 17, 6);
      ctx.fillStyle = "#d93b3b";
      ctx.fillRect(x + 10, y + 8, 14, 6);
      ctx.fillStyle = "#fff8e7";
      ctx.fillRect(x + 20, y + 9, 4, 4);
    } else if (ch === "b") {
      // Classroom chair rows: slow to cross.
      ctx.fillStyle = "#7699b8";
      ctx.fillRect(x + 4, y + 8, 9, 9);
      ctx.fillRect(x + 19, y + 8, 9, 9);
      ctx.fillStyle = "#486581";
      ctx.fillRect(x + 4, y + 5, 9, 4);
      ctx.fillRect(x + 19, y + 5, 9, 4);
      ctx.fillRect(x + 6, y + 17, 2, 5);
      ctx.fillRect(x + 21, y + 17, 2, 5);
    } else if (ch === "w") {
      // Board spotlight zone: easier for the lecturer to notice you.
      ctx.fillStyle = "rgba(255,255,255,0.4)";
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = "#14532d";
      ctx.fillRect(x + 3, y + 3, TILE - 6, 8);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x + 6, y + 6, 12, 1);
      ctx.fillRect(x + 6, y + 8, 8, 1);
    } else if (ch === "s") {
      // Slippery spill: faster, less control.
      ctx.fillStyle = "rgba(127,212,255,0.55)";
      ctx.beginPath();
      ctx.ellipse(x + 16, y + 17, 13, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.beginPath();
      ctx.ellipse(x + 11, y + 14, 5, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ff9f1c";
      ctx.fillRect(x + 20, y + 11, 4, 3);
    } else if (ch === "R") {
      // Graduation red carpet: fast but exposed.
      ctx.fillStyle = "#c1121f";
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = "#ffd23f";
      ctx.fillRect(x + 2, y, 2, TILE);
      ctx.fillRect(x + TILE - 4, y, 2, TILE);
      ctx.fillRect(x + 14, y + 4, 4, 7);
      ctx.fillRect(x + 14, y + 21, 4, 7);
    }
  }

  const SPECIAL_TILES = "%rnbwsR";

  function drawTiles() {
    const theme = level.theme;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = col * TILE;
        const y = row * TILE;
        const cell = grid[row][col];
        if (cell === "#") {
          drawWallTile(theme, x, y, col, row);
        } else {
          ctx.fillStyle = (col + row) % 2 === 0 ? theme.floorA : theme.floorB;
          ctx.fillRect(x, y, TILE, TILE);
          if (SPECIAL_TILES.includes(cell)) {
            drawSpecialTile(cell, x, y, col, row);
          } else if (cell === ".") {
            drawFloorProp(theme, x, y, col, row);
            if (hash2(col, row) < 12) {
              ctx.fillStyle = "rgba(60,50,20,0.12)";
              ctx.fillRect(x + 6 + (hash2(row, col) % 16), y + 7 + (hash2(col * 3, row) % 16), 4, 3);
            }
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

  function drawDosenSprite(boss) {
    const info = (level.theme && level.theme.boss) || {};
    const shirt = info.shirt || "#e63946";
    const pants = info.pants || "#26324d";
    const hair = info.hair || "#2b2b2b";
    const bob = Math.abs(Math.sin(boss.phase)) * 1.5;
    ctx.save();
    ctx.translate(boss.x, boss.y - bob);

    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fillRect(-10, 12, 20, 4);

    const U = 2;
    const r = (x, y, w, h, color) => {
      ctx.fillStyle = color;
      ctx.fillRect((x - 8) * U, (y - 8) * U, w * U, h * U);
    };
    const facingLeft = boss.dirX < 0;
    const frame = Math.floor(boss.phase / 2) % 2;

    // Legs + shoes.
    r(4, 11, 3, frame === 0 ? 4 : 3, pants);
    r(9, 11, 3, frame === 0 ? 3 : 4, pants);
    r(4, 14, 3, 1, "#141414");
    r(9, 14, 3, 1, "#141414");

    // Torso + arms.
    r(3, 7, 10, 4, shirt);
    r(2, 7, 1, 4, shirt);
    r(13, 7, 1, 4, shirt);
    r(2, 11, 1, 1, "#e8b48c");
    r(13, 11, 1, 1, "#e8b48c");

    // Head.
    r(4, 3, 8, 4, "#e8b48c");
    r(3, 2, 10, 2, hair);
    r(3, 4, 1, 2, hair);
    r(12, 4, 1, 2, hair);
    if (info.glasses) {
      r(4, 5, 3, 1, "#191225");
      r(9, 5, 3, 1, "#191225");
      r(7, 5, 2, 1, "#191225");
    } else {
      r(5, 5, 1, 1, "#191225");
      r(10, 5, 1, 1, "#191225");
    }
    r(7, 6, 2, 1, "#9a5638");

    // Per-level accessory in the right hand.
    const acc = info.accessory || "cap";
    if (acc === "cap") {
      r(3, 1, 10, 2, "#e63946");
      r(facingLeft ? 1 : 12, 2, 4, 1, "#e63946");
    } else if (acc === "book") {
      r(13, 8, 3, 4, "#8b5a2b");
      r(14, 9, 2, 2, "#fff8e7");
    } else if (acc === "pointer") {
      r(14, 4, 1, 7, "#ffd23f");
      r(14, 3, 1, 1, "#d93b3b");
    } else if (acc === "tray") {
      r(12, 10, 5, 1, "#d9dee8");
      r(13, 8, 3, 2, "#ff9f1c");
    } else if (acc === "scroll") {
      r(14, 7, 2, 5, "#fff8e7");
      r(14, 8, 2, 1, "#ffd23f");
      r(14, 11, 2, 1, "#ffd23f");
    }

    ctx.restore();

    // Alert bubble: "!" while chasing, "?" while searching last seen tile.
    let symbol = null;
    let bubbleColor = "#d93b3b";
    if (boss.state === "chase") {
      symbol = "!";
      bubbleColor = "#d93b3b";
    } else if (boss.state === "search") {
      symbol = "?";
      bubbleColor = "#e0a800";
    }
    if (symbol) {
      const bx = boss.x - 6;
      const by = boss.y - 34 + Math.sin(animTime * 6) * 1.5;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(bx, by, 12, 14);
      ctx.fillStyle = "#191225";
      ctx.fillRect(bx - 1, by - 1, 14, 2);
      ctx.fillRect(bx - 1, by + 13, 14, 2);
      ctx.fillRect(bx - 1, by, 2, 14);
      ctx.fillRect(bx + 11, by, 2, 14);
      ctx.font = "bold 11px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = bubbleColor;
      ctx.fillText(symbol, boss.x, by + 8);
    }
  }

  function drawEnemySprite(enemy) {
    if (enemy.type === "dosen") {
      drawDosenSprite(enemy);
      return;
    }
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

  function drawHiddenIndicator() {
    if (!player || state !== STATE.PLAYING) return;
    const ch = tileCharAt(Math.floor(player.x / TILE), Math.floor(player.y / TILE));
    if (ch !== "%" && ch !== "r") return;
    const label = ch === "%" ? "SEMBUNYI" : "SENYAP";
    ctx.font = "bold 7px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const w = ctx.measureText(label).width + 10;
    const x = player.x - w / 2;
    const y = player.y - 30;
    ctx.fillStyle = ch === "%" ? "rgba(47,122,63,0.92)" : "rgba(109,40,168,0.92)";
    ctx.fillRect(x, y, w, 12);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, player.x, y + 7);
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
    if (boss) drawDosenSprite(boss);
    drawPlayerSprite();
    drawHiddenIndicator();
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

  // Optional test hook (only with ?debug=1 in the URL); unused in normal play.
  if (new URLSearchParams(globalThis.location.search).get("debug") === "1") {
    globalThis.__kampusDebug = {
      getBoss: () =>
        boss ? { state: boss.state, tileX: boss.tileX, tileY: boss.tileY, x: boss.x, y: boss.y } : null,
      getPlayerTile: () =>
        player ? { x: Math.floor(player.x / TILE), y: Math.floor(player.y / TILE) } : null,
      teleportBoss: (col, row) => {
        if (!boss || !Number.isInteger(col) || !Number.isInteger(row)) return false;
        if (col < 0 || row < 0 || col >= cols || row >= rows || tileCharAt(col, row) === "#") return false;
        boss.tileX = col;
        boss.tileY = row;
        boss.x = col * TILE + TILE / 2;
        boss.y = row * TILE + TILE / 2;
        boss.dirX = 0;
        boss.dirY = 0;
        boss.state = "patrol";
        boss.path = [];
        boss.lastSeen = null;
        return true;
      },
      startLevel: (index) => {
        if (!Number.isInteger(index) || index < 0 || index >= LEVELS_DATA.length) return false;
        score = 0;
        lives = 3;
        totalElapsed = 0;
        loadLevel(index);
        if (!level) return false;
        state = STATE.PLAYING;
        showOverlay(null);
        return true;
      },
      teleportPlayer: (col, row) => {
        if (!player || !Number.isInteger(col) || !Number.isInteger(row)) return false;
        if (col < 0 || row < 0 || col >= cols || row >= rows || tileCharAt(col, row) === "#") return false;
        player.x = col * TILE + TILE / 2;
        player.y = row * TILE + TILE / 2;
        player.prevTileChar = "";
        return true;
      },
    };
  }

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
