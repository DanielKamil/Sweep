(function () {
  "use strict";

  var canvas = document.getElementById("game");
  var ctx = canvas.getContext("2d");

  var armyEl = document.getElementById("army");
  var armyWrap = document.getElementById("armyWrap");
  var scoreEl = document.getElementById("score");
  var bestEl = document.getElementById("best");
  var overlayEl = document.getElementById("overlay");
  var resultEl = document.getElementById("result");
  var taglineEl = document.getElementById("tagline");
  var finalScoreEl = document.getElementById("finalScore");
  var finalArmyEl = document.getElementById("finalArmy");
  var finalDistEl = document.getElementById("finalDist");
  var newBestEl = document.getElementById("newBest");
  var playBtn = document.getElementById("play");
  var soundBtn = document.getElementById("sound");

  var BEST_KEY = "gate-rush-best";
  var MUTE_KEY = "gate-rush-muted";

  var LANE_MAX_W = 420;
  var PLAYER_Y_FRAC = 0.74;
  var START_ARMY = 8;
  var BASE_SPEED = 300;
  var MAX_SPEED = 580;
  var FEATURE_GAP = 330;

  // ---------------------------------------------------------------- viewport

  var W = 0;
  var H = 0;
  var laneW = 0;
  var laneX0 = 0;
  var playerY = 0;

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    laneW = Math.min(LANE_MAX_W, W * 0.74);
    laneX0 = (W - laneW) / 2;
    playerY = H * PLAYER_Y_FRAC;
  }

  function laneX(t) {
    return laneX0 + t * laneW;
  }

  // ------------------------------------------------------------------- state

  var state = "menu";
  var traveled = 0;
  var speed = BASE_SPEED;
  var army = 0;
  var peakArmy = 0;
  var score = 0;
  var best = 0;
  var px = 0.5;
  var targetPx = 0.5;
  var keyDir = 0;
  var timeScale = 1;
  var shake = 0;
  var flash = null;
  var deadAt = 0;
  var threat = START_ARMY;
  var featureIndex = 0;
  var nextFeatureY = 0;
  var nextSceneryY = 0;
  var time = 0;

  var features = [];
  var scenery = [];
  var particles = [];
  var floats = [];
  var units = [];

  try {
    best = parseInt(localStorage.getItem(BEST_KEY), 10) || 0;
  } catch (e) {
    best = 0;
  }
  bestEl.textContent = fmt(best);

  function rand(a, b) {
    return a + Math.random() * (b - a);
  }

  function randInt(a, b) {
    return Math.floor(rand(a, b + 1));
  }

  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }

  // Armies snowball fast once the ×gates line up, so keep the HUD readable.
  function fmt(n) {
    var v = Math.round(n);
    var sign = v < 0 ? "-" : "";
    v = Math.abs(v);
    if (v < 10000) return sign + v;
    if (v < 1e6) return sign + (v / 1e3).toFixed(v < 1e5 ? 1 : 0) + "K";
    if (v < 1e9) return sign + (v / 1e6).toFixed(1) + "M";
    return sign + (v / 1e9).toFixed(1) + "B";
  }

  // ------------------------------------------------------------------- audio

  var audioCtx = null;
  var muted = false;
  try {
    muted = localStorage.getItem(MUTE_KEY) === "1";
  } catch (e) {
    muted = false;
  }
  soundBtn.classList.toggle("muted", muted);
  soundBtn.innerHTML = muted ? "&#128263;" : "&#128266;";

  function ensureAudio() {
    if (!audioCtx) {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  }

  function tone(freq, dur, type, vol, slideTo, delay) {
    if (muted) return;
    var ac = ensureAudio();
    if (!ac) return;
    var t0 = ac.currentTime + (delay || 0);
    var osc = ac.createOscillator();
    var gain = ac.createGain();
    osc.type = type || "square";
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol || 0.18, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(dur, vol, freq) {
    if (muted) return;
    var ac = ensureAudio();
    if (!ac) return;
    var len = Math.floor(ac.sampleRate * dur);
    var buf = ac.createBuffer(1, len, ac.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    var src = ac.createBufferSource();
    src.buffer = buf;
    var filter = ac.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = freq || 900;
    var gain = ac.createGain();
    gain.gain.value = vol || 0.25;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    src.start();
  }

  var sfx = {
    good: function (step) {
      var base = 520 * Math.pow(1.06, Math.min(step || 0, 8));
      tone(base, 0.09, "square", 0.14);
      tone(base * 1.5, 0.12, "square", 0.12, null, 0.07);
    },
    bad: function () {
      tone(210, 0.22, "sawtooth", 0.16, 90);
    },
    coin: function () {
      tone(1180, 0.06, "square", 0.09);
      tone(1560, 0.07, "square", 0.07, null, 0.05);
    },
    clash: function () {
      noise(0.28, 0.3, 1400);
      tone(120, 0.18, "sawtooth", 0.14, 60);
    },
    smash: function () {
      noise(0.5, 0.35, 700);
      tone(90, 0.4, "sawtooth", 0.18, 40);
      tone(660, 0.2, "square", 0.1, 990, 0.06);
    },
    dead: function () {
      tone(320, 0.5, "sawtooth", 0.2, 70);
      noise(0.5, 0.2, 500);
    }
  };

  function buzz(ms) {
    if (!muted && navigator.vibrate) navigator.vibrate(ms);
  }

  // ------------------------------------------------------------------ effects

  function burst(x, y, n, color, power) {
    for (var i = 0; i < n; i++) {
      var a = rand(0, Math.PI * 2);
      var s = rand(0.3, 1) * (power || 220);
      particles.push({
        x: x,
        y: y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 60,
        life: rand(0.35, 0.8),
        max: 0.8,
        r: rand(2, 5),
        color: color
      });
    }
  }

  function popText(x, y, text, color, size) {
    floats.push({
      x: x,
      y: y,
      text: text,
      color: color,
      size: size || 30,
      life: 0.9,
      max: 0.9
    });
  }

  function setFlash(color, strength) {
    flash = { color: color, a: strength };
  }

  // ------------------------------------------------------------------- crowd

  var GOLDEN = Math.PI * (3 - Math.sqrt(5));

  function crowdSpacing(count) {
    var n = Math.max(1, count);
    return clamp((laneW * 0.33) / Math.sqrt(n), 6.2, 12);
  }

  function crowdRadius(count) {
    // Only 200 soldiers are ever drawn, so the hit radius stops growing there too.
    return crowdSpacing(count) * Math.sqrt(clamp(count, 1, 200));
  }

  function slotPos(i, spacing) {
    var r = spacing * Math.sqrt(i + 0.4);
    var a = i * GOLDEN;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r * 0.78 };
  }

  function syncUnits() {
    var want = Math.min(army, 200);
    while (units.length < want) {
      units.push({ x: rand(-30, 30), y: rand(-20, 20), bob: rand(0, 6.28) });
    }
    while (units.length > want) {
      units.pop();
    }
  }

  function drawSoldier(x, y, r, body, head, dark) {
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.85, r * 0.95, r * 0.42, 0, 0, 6.2832);
    ctx.fill();

    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.15, r * 0.82, r * 0.95, 0, 0, 6.2832);
    ctx.fill();

    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.78, r * 0.88, 0, 0, 6.2832);
    ctx.fill();

    ctx.fillStyle = head;
    ctx.beginPath();
    ctx.arc(x, y - r * 0.72, r * 0.5, 0, 6.2832);
    ctx.fill();
  }

  function drawCrowd(cx, cy, count, spacing, colors, seed, t) {
    var n = Math.min(count, 200);
    var r = clamp(spacing * 0.46, 2.6, 7.5);
    for (var i = 0; i < n; i++) {
      var p = slotPos(i, spacing);
      var bob = Math.sin(t * 9 + i * 1.7 + seed) * r * 0.35;
      drawSoldier(cx + p.x, cy + p.y + bob, r, colors[0], colors[1], colors[2]);
    }
  }

  function drawPlayerCrowd(dt) {
    syncUnits();
    var spacing = crowdSpacing(army);
    var cx = laneX(px);
    var r = clamp(spacing * 0.46, 2.6, 7.5);
    for (var i = 0; i < units.length; i++) {
      var u = units[i];
      var p = slotPos(i, spacing);
      var k = 1 - Math.pow(0.0009, dt);
      u.x += (p.x - u.x) * k;
      u.y += (p.y - u.y) * k;
      var bob = Math.sin(time * 11 + u.bob) * r * 0.45;
      drawSoldier(cx + u.x, playerY + u.y + bob, r, "#3f7ee8", "#ffd7b0", "#22447e");
    }
  }

  // ------------------------------------------------------------------ spawner

  // Difficulty chases your army instead of matching it: it climbs slower than a
  // ×2 streak and drops quickly after a wipe, which is what lets the crowd
  // snowball and what makes a bad run recoverable.
  function power() {
    return Math.max(6, threat);
  }

  // Forts and full-width blocks have to be fought, so they are sized off
  // whichever is smaller — you can always punch through what you can't dodge.
  function unavoidablePower() {
    return Math.max(6, Math.min(threat, army));
  }

  function gateLabel(op) {
    if (op.type === "mul") return "×" + op.v;
    if (op.type === "div") return "÷" + op.v;
    if (op.type === "add") return "+" + fmt(op.v);
    return "−" + fmt(op.v);
  }

  function isGood(op) {
    return op.type === "mul" || op.type === "add";
  }

  function goodOp() {
    if (Math.random() < 0.45) {
      return { type: "mul", v: Math.random() < 0.78 ? 2 : 3 };
    }
    var v = Math.round(clamp(power() * rand(0.35, 0.9), 5, 140));
    return { type: "add", v: v };
  }

  function badOp() {
    if (Math.random() < 0.4) {
      return { type: "div", v: 2 };
    }
    var v = Math.round(clamp(power() * rand(0.3, 0.7), 4, 120));
    return { type: "sub", v: v };
  }

  function spawnGates() {
    var doors = Math.random() < (traveled > 4000 ? 0.35 : 0.12) ? 3 : 2;
    var ops = [];
    var bothBad = traveled > 2500 && Math.random() < Math.min(0.32, 0.12 + traveled / 60000);
    for (var i = 0; i < doors; i++) {
      ops.push(bothBad ? badOp() : Math.random() < 0.5 ? goodOp() : badOp());
    }
    if (!bothBad && !ops.some(isGood)) ops[randInt(0, doors - 1)] = goodOp();
    if (!bothBad && ops.every(isGood) && Math.random() < 0.75) {
      ops[randInt(0, doors - 1)] = badOp();
    }
    features.push({ kind: "gates", worldY: nextFeatureY, ops: ops, hit: -1 });
  }

  function spawnEnemies() {
    var blocks = [];
    var roll = Math.random();
    if (roll < 0.22) {
      // Wall of reds: no way around it, so it has to be beatable head-on.
      blocks.push({ cx: 0.5, w: rand(0.92, 1.0), soft: true });
    } else if (roll < 0.55) {
      // Two flanks with a corridor down the middle.
      blocks.push({ cx: rand(0.1, 0.16), w: rand(0.24, 0.3) });
      blocks.push({ cx: rand(0.84, 0.9), w: rand(0.24, 0.3) });
    } else {
      // One block, always leaving at least ~a quarter of the lane free.
      blocks.push({ cx: rand(0.24, 0.76), w: rand(0.3, 0.44 + Math.min(0.08, traveled / 200000)) });
    }
    for (var i = 0; i < blocks.length; i++) {
      blocks[i].count = Math.max(
        2,
        Math.round(
          blocks[i].soft
            ? unavoidablePower() * rand(0.2, 0.45)
            : power() * rand(0.35, 0.75)
        )
      );
      blocks[i].dead = false;
      blocks[i].seed = rand(0, 6.28);
    }
    features.push({ kind: "enemies", worldY: nextFeatureY, blocks: blocks });
  }

  function spawnFort() {
    var hp = Math.max(10, Math.round(unavoidablePower() * rand(0.45, 0.8) + traveled / 700));
    features.push({ kind: "fort", worldY: nextFeatureY, hp: hp, brokenAt: 0 });
  }

  function spawnCoins() {
    var cx = rand(0.2, 0.8);
    var n = randInt(4, 7);
    var y = nextFeatureY - FEATURE_GAP * 0.55;
    var coins = [];
    for (var i = 0; i < n; i++) {
      coins.push({
        worldY: y + i * 42,
        x: clamp(cx + Math.sin(i * 0.8) * 0.12, 0.1, 0.9),
        taken: false
      });
    }
    features.push({ kind: "coins", worldY: y, coins: coins });
  }

  function spawnFeatures() {
    while (nextFeatureY < traveled + H * 1.15) {
      var i = featureIndex++;
      if (i === 0) {
        nextFeatureY += FEATURE_GAP * 1.3;
        spawnGates();
      } else if (i % 7 === 6) {
        spawnFort();
      } else if (i % 2 === 0) {
        spawnGates();
      } else {
        spawnEnemies();
      }
      if (i > 0 && Math.random() < 0.4) spawnCoins();
      // Rows crowd together the further you get.
      nextFeatureY += FEATURE_GAP - Math.min(90, traveled / 200) + rand(0, 120);
    }
  }

  function spawnScenery() {
    while (nextSceneryY < traveled + H * 1.3) {
      var side = Math.random() < 0.5 ? -1 : 1;
      scenery.push({
        worldY: nextSceneryY,
        side: side,
        // Fraction across the grass band, so nothing is clipped by the screen
        // edge on a narrow phone or stranded mid-field on a wide desktop.
        band: rand(0.12, 0.88),
        size: rand(14, 28),
        type: Math.random() < 0.78 ? "tree" : "rock"
      });
      nextSceneryY += rand(50, 150);
    }
  }

  // ---------------------------------------------------------------- gameplay

  function screenY(worldY) {
    return playerY - (worldY - traveled);
  }

  function addArmy(n) {
    army = Math.max(0, Math.round(n));
    if (army > peakArmy) peakArmy = army;
    armyEl.textContent = fmt(army);
    armyWrap.classList.remove("pop");
    void armyWrap.offsetWidth;
    armyWrap.classList.add("pop");
  }

  function hurtFlash(on) {
    armyWrap.classList.toggle("hurt", on);
    if (on) setTimeout(function () { armyWrap.classList.remove("hurt"); }, 260);
  }

  var goodStreak = 0;

  function applyGate(f) {
    var doors = f.ops.length;
    var idx = clamp(Math.floor(px * doors), 0, doors - 1);
    var op = f.ops[idx];
    f.hit = idx;
    var before = army;
    var next;
    if (op.type === "mul") next = army * op.v;
    else if (op.type === "div") next = Math.floor(army / op.v);
    else if (op.type === "add") next = army + op.v;
    else next = army - op.v;
    // A bad gate never ends the run on its own — you always keep one soldier and
    // a chance to rebuild. Only the reds and the fort can actually kill you.
    addArmy(Math.max(1, next));

    var delta = army - before;
    var x = laneX((idx + 0.5) / doors);
    var y = screenY(f.worldY);
    if (delta >= 0) {
      goodStreak++;
      sfx.good(goodStreak);
      popText(x, y, "+" + fmt(delta), "#8dff9a", 34);
      burst(x, y, 14, "#7de08a", 180);
      score += delta * 2;
    } else {
      goodStreak = 0;
      sfx.bad();
      hurtFlash(true);
      popText(x, y, fmt(delta), "#ff9a9a", 34);
      burst(x, y, 12, "#e06a6a", 160);
      shake = Math.max(shake, 6);
    }
  }

  function applyEnemies(f) {
    // Forgiving hit box: the crowd's stragglers don't drag you into a fight.
    var myR = Math.min(crowdRadius(army) * 0.35, laneW * 0.07);
    var fought = 0;
    for (var i = 0; i < f.blocks.length; i++) {
      var b = f.blocks[i];
      if (b.dead) continue;
      var half = (b.w * laneW) / 2;
      var dist = Math.abs(laneX(px) - laneX(b.cx));
      if (dist > half + myR) continue;
      var loss = Math.min(army, b.count);
      addArmy(army - loss);
      b.count -= loss;
      b.dead = b.count <= 0;
      fought += loss;
      score += loss * 4;
      var x = laneX(b.cx);
      var y = screenY(f.worldY);
      burst(x, y, 26, "#ff6b5e", 300);
      burst(x, y, 10, "#ffd166", 240);
      popText(x, y - 22, "-" + fmt(loss), "#ffb4a8", 30);
    }
    if (fought > 0) {
      sfx.clash();
      buzz(45);
      shake = Math.max(shake, 12);
      timeScale = 0.35;
      goodStreak = 0;
      setFlash("255,90,70", 0.28);
      hurtFlash(true);
      if (army <= 0) die();
    }
  }

  function applyFort(f) {
    var x = W / 2;
    var y = screenY(f.worldY);
    if (army >= f.hp) {
      addArmy(army - f.hp);
      score += f.hp * 6;
      f.brokenAt = time;
      sfx.smash();
      buzz([20, 40, 60]);
      shake = Math.max(shake, 20);
      timeScale = 0.3;
      setFlash("255,214,102", 0.4);
      burst(x, y, 60, "#c08b52", 420);
      burst(x, y, 24, "#ffd166", 340);
      popText(x, y - 30, "SMASH!", "#ffd166", 40);
      if (army <= 0) die();
    } else {
      addArmy(0);
      shake = Math.max(shake, 22);
      setFlash("255,70,60", 0.5);
      burst(laneX(px), playerY, 40, "#3f7ee8", 340);
      die();
    }
  }

  function checkFeatures() {
    for (var i = 0; i < features.length; i++) {
      var f = features[i];
      if (f.kind === "coins") {
        for (var c = 0; c < f.coins.length; c++) {
          var coin = f.coins[c];
          if (coin.taken) continue;
          if (traveled >= coin.worldY - 14 && traveled <= coin.worldY + 26) {
            var reach = crowdRadius(army) * 0.6 + 16;
            if (Math.abs(laneX(px) - laneX(coin.x)) < reach) {
              coin.taken = true;
              score += 25;
              sfx.coin();
              burst(laneX(coin.x), screenY(coin.worldY), 6, "#ffd166", 140);
            }
          }
        }
        continue;
      }
      if (f.done) continue;
      if (traveled >= f.worldY) {
        f.done = true;
        if (f.kind === "gates") applyGate(f);
        else if (f.kind === "enemies") applyEnemies(f);
        else if (f.kind === "fort") applyFort(f);
      }
    }
    while (features.length && features[0].worldY < traveled - H) features.shift();
    while (scenery.length && scenery[0].worldY < traveled - H) scenery.shift();
  }

  function die() {
    if (state !== "playing") return;
    state = "dead";
    deadAt = time;
    addArmy(0);
    sfx.dead();
    buzz([40, 60, 120]);
    shake = Math.max(shake, 18);
    if (score > best) {
      best = Math.floor(score);
      try {
        localStorage.setItem(BEST_KEY, String(best));
      } catch (e) {
        /* storage unavailable */
      }
    }
  }

  function showGameOver() {
    finalScoreEl.textContent = fmt(score);
    finalArmyEl.textContent = fmt(peakArmy);
    finalDistEl.textContent = Math.floor(traveled / 10) + " m";
    bestEl.textContent = fmt(best);
    newBestEl.classList.toggle("hidden", Math.floor(score) < best);
    resultEl.classList.remove("hidden");
    taglineEl.textContent = "Your army fell. Stack more troops before the reds.";
    playBtn.textContent = "Play Again";
    overlayEl.classList.remove("hidden");
  }

  function startGame() {
    ensureAudio();
    state = "playing";
    traveled = 0;
    speed = BASE_SPEED;
    score = 0;
    peakArmy = 0;
    px = 0.5;
    targetPx = 0.5;
    timeScale = 1;
    shake = 0;
    flash = null;
    goodStreak = 0;
    threat = START_ARMY;
    featureIndex = 0;
    nextFeatureY = 400;
    nextSceneryY = -200;
    features = [];
    scenery = [];
    particles = [];
    floats = [];
    units = [];
    addArmy(START_ARMY);
    scoreEl.textContent = "0";
    overlayEl.classList.add("hidden");
    spawnFeatures();
    spawnScenery();
  }

  // ------------------------------------------------------------------ render

  function drawBackground() {
    ctx.fillStyle = "#4a7c3f";
    ctx.fillRect(0, 0, W, H);

    var band = 130;
    var start = Math.floor((traveled - H) / band) * band;
    for (var y = start; y < traveled + H; y += band) {
      var sy = screenY(y);
      if (sy < -band || sy > H + band) continue;
      ctx.fillStyle = (Math.floor(y / band) % 2 === 0) ? "#527f45" : "#4a7c3f";
      ctx.fillRect(0, sy, W, band);
    }

    // dirt path
    ctx.fillStyle = "#b98b56";
    ctx.fillRect(laneX0 - 10, 0, laneW + 20, H);
    ctx.fillStyle = "rgba(0,0,0,0.06)";
    ctx.fillRect(laneX0 - 10, 0, 8, H);
    ctx.fillRect(laneX0 + laneW + 2, 0, 8, H);

    var speckle = Math.floor((traveled - H) / 40) * 40;
    ctx.fillStyle = "rgba(120,84,46,0.35)";
    for (var s = speckle; s < traveled + H; s += 40) {
      var ssy = screenY(s);
      if (ssy < -20 || ssy > H + 20) continue;
      var r1 = ((Math.sin(s * 12.9898) * 43758.5453) % 1 + 1) % 1;
      var r2 = ((Math.sin(s * 78.233) * 12345.6789) % 1 + 1) % 1;
      ctx.fillRect(laneX(r1 * 0.95), ssy, 14 + r2 * 20, 5);
    }

    // fence posts along both edges
    var fence = 74;
    var f0 = Math.floor((traveled - H) / fence) * fence;
    for (var fy = f0; fy < traveled + H; fy += fence) {
      var fsy = screenY(fy);
      if (fsy < -40 || fsy > H + 40) continue;
      drawPost(laneX0 - 20, fsy);
      drawPost(laneX0 + laneW + 12, fsy);
    }
  }

  function drawPost(x, y) {
    ctx.fillStyle = "rgba(0,0,0,0.2)";
    ctx.fillRect(x + 2, y + 24, 9, 5);
    ctx.fillStyle = "#8a5c33";
    ctx.fillRect(x, y, 9, 28);
    ctx.fillStyle = "#a67141";
    ctx.fillRect(x, y, 5, 28);
    ctx.fillStyle = "#7a4f2b";
    ctx.fillRect(x - 6, y + 8, 21, 5);
  }

  function drawScenery() {
    for (var i = 0; i < scenery.length; i++) {
      var s = scenery[i];
      var sy = screenY(s.worldY);
      if (sy < -60 || sy > H + 60) continue;
      var grass = laneX0;
      if (grass < 24) continue;
      var x = s.side < 0 ? grass * s.band : W - grass * s.band;
      var size = Math.min(s.size, grass * 0.34);
      ctx.fillStyle = "rgba(0,0,0,0.18)";
      ctx.beginPath();
      ctx.ellipse(x, sy + size * 0.5, size * 0.7, size * 0.28, 0, 0, 6.2832);
      ctx.fill();
      if (s.type === "rock") {
        ctx.fillStyle = "#8b8f92";
        ctx.beginPath();
        ctx.ellipse(x, sy, size * 0.5, size * 0.38, 0, 0, 6.2832);
        ctx.fill();
        ctx.fillStyle = "#a4a8ab";
        ctx.beginPath();
        ctx.ellipse(x - size * 0.1, sy - size * 0.1, size * 0.3, size * 0.2, 0, 0, 6.2832);
        ctx.fill();
      } else {
        ctx.fillStyle = "#6b4423";
        ctx.fillRect(x - 3, sy - size * 0.2, 6, size * 0.7);
        ctx.fillStyle = "#2f6b32";
        ctx.beginPath();
        ctx.arc(x, sy - size * 0.35, size * 0.62, 0, 6.2832);
        ctx.fill();
        ctx.fillStyle = "#3d8340";
        ctx.beginPath();
        ctx.arc(x - size * 0.12, sy - size * 0.5, size * 0.45, 0, 6.2832);
        ctx.fill();
      }
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawGates(f) {
    var y = screenY(f.worldY);
    var h = 92;
    var top = y - h;
    if (top > H + 40 || y < -60) return;
    var doors = f.ops.length;
    var dw = laneW / doors;
    for (var i = 0; i < doors; i++) {
      var op = f.ops[i];
      var good = isGood(op);
      var x = laneX0 + i * dw;
      var picked = f.hit === i;
      var a = picked ? 0.18 : 0.42;
      ctx.fillStyle = good ? "rgba(64,200,110," + a + ")" : "rgba(230,70,70," + a + ")";
      ctx.fillRect(x + 4, top, dw - 8, h);
      ctx.fillStyle = good ? "#3fc46c" : "#e04747";
      ctx.fillRect(x + 4, top, dw - 8, 12);
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      ctx.fillRect(x + 4, top, dw - 8, 4);

      ctx.save();
      ctx.globalAlpha = picked ? 0.35 : 1;
      ctx.fillStyle = "#fff";
      ctx.font = "800 " + Math.round(clamp(dw * 0.32, 22, 44)) + "px 'Trebuchet MS', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 5;
      ctx.strokeStyle = "rgba(0,0,0,0.45)";
      ctx.strokeText(gateLabel(op), x + dw / 2, top + h / 2 + 4);
      ctx.fillText(gateLabel(op), x + dw / 2, top + h / 2 + 4);
      ctx.restore();
    }
    for (var p = 0; p <= doors; p++) {
      var pxp = laneX0 + p * dw;
      ctx.fillStyle = "#f0f3f5";
      ctx.fillRect(pxp - 3, top - 6, 6, h + 6);
      ctx.fillStyle = "#c3ccd2";
      ctx.fillRect(pxp - 3, top - 6, 3, h + 6);
    }
  }

  function drawEnemies(f) {
    var y = screenY(f.worldY);
    if (y > H + 80 || y < -120) return;
    for (var i = 0; i < f.blocks.length; i++) {
      var b = f.blocks[i];
      if (b.dead || b.count <= 0) continue;
      var spacing = clamp((b.w * laneW * 0.42) / Math.sqrt(Math.max(1, b.count)), 6, 14);
      drawCrowd(laneX(b.cx), y, b.count, spacing, ["#e2564a", "#ffd7b0", "#8e2f26"], b.seed, time);
      var badgeY = y - crowdRadius(b.count) * 0.5 - 26;
      drawBadge(laneX(b.cx), badgeY, fmt(b.count), "#c0392b");
    }
  }

  function drawBadge(x, y, text, color) {
    ctx.font = "800 20px 'Trebuchet MS', sans-serif";
    var w = Math.max(40, ctx.measureText(text).width + 22);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    roundRect(x - w / 2, y - 14, w, 30, 15);
    ctx.fill();
    ctx.fillStyle = color;
    roundRect(x - w / 2 + 2, y - 12, w - 4, 26, 13);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y + 1);
  }

  function drawFort(f) {
    var y = screenY(f.worldY);
    if (y > H + 120 || y < -160) return;
    var h = 64;
    var top = y - h;
    var x0 = laneX0 - 14;
    var w = laneW + 28;
    if (f.brokenAt) {
      // Rubble settling where the wall stood.
      var k = clamp(1 - (time - f.brokenAt) / 0.7, 0, 1);
      if (k <= 0) return;
      ctx.save();
      ctx.globalAlpha = k * 0.7;
      ctx.fillStyle = "#6b4423";
      ctx.fillRect(x0, y - h * 0.35 * k, w, h * 0.35 * k);
      ctx.restore();
      return;
    }
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fillRect(x0, y, w, 10);
    ctx.fillStyle = "#7a4f2b";
    ctx.fillRect(x0, top, w, h);
    ctx.fillStyle = "#8f5f35";
    for (var i = 0; i < 8; i++) {
      ctx.fillRect(x0 + (w / 8) * i + 2, top, w / 8 - 4, h - 6);
    }
    ctx.fillStyle = "#5e3b20";
    ctx.fillRect(x0, top + h - 8, w, 8);
    for (var b = 0; b < 6; b++) {
      ctx.fillStyle = "#8f5f35";
      ctx.fillRect(x0 + (w / 6) * b + 4, top - 14, w / 6 - 8, 14);
    }
    drawBadge(W / 2, top - 30, fmt(f.hp), "#7a4f2b");
  }

  function drawCoins(f) {
    for (var i = 0; i < f.coins.length; i++) {
      var c = f.coins[i];
      if (c.taken) continue;
      var y = screenY(c.worldY);
      if (y < -30 || y > H + 30) continue;
      var x = laneX(c.x);
      var s = 1 + Math.sin(time * 6 + i) * 0.12;
      ctx.fillStyle = "rgba(0,0,0,0.2)";
      ctx.beginPath();
      ctx.ellipse(x, y + 10, 9, 4, 0, 0, 6.2832);
      ctx.fill();
      ctx.fillStyle = "#d9a01f";
      ctx.beginPath();
      ctx.ellipse(x, y, 11 * s, 11, 0, 0, 6.2832);
      ctx.fill();
      ctx.fillStyle = "#ffd166";
      ctx.beginPath();
      ctx.ellipse(x, y - 1, 8 * s, 8, 0, 0, 6.2832);
      ctx.fill();
    }
  }

  function drawEffects(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 620 * dt;
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, 6.2832);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (var j = floats.length - 1; j >= 0; j--) {
      var fl = floats[j];
      fl.life -= dt;
      if (fl.life <= 0) {
        floats.splice(j, 1);
        continue;
      }
      var k = fl.life / fl.max;
      fl.y -= 46 * dt;
      ctx.globalAlpha = clamp(k * 1.5, 0, 1);
      ctx.font = "800 " + Math.round(fl.size * (1 + (1 - k) * 0.15)) + "px 'Trebuchet MS', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 6;
      ctx.strokeStyle = "rgba(0,0,0,0.5)";
      ctx.strokeText(fl.text, fl.x, fl.y);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fl.x, fl.y);
    }
    ctx.globalAlpha = 1;
  }

  function render(dt) {
    ctx.save();
    if (shake > 0.2) {
      ctx.translate(rand(-shake, shake), rand(-shake, shake));
    }

    drawBackground();
    drawScenery();

    for (var i = 0; i < features.length; i++) {
      var f = features[i];
      if (f.kind === "gates") drawGates(f);
      else if (f.kind === "coins") drawCoins(f);
      else if (f.kind === "fort") drawFort(f);
    }
    for (var e = 0; e < features.length; e++) {
      if (features[e].kind === "enemies") drawEnemies(features[e]);
    }

    if (state !== "dead" || time - deadAt < 0.25) drawPlayerCrowd(dt);
    drawEffects(dt);
    ctx.restore();

    if (flash && flash.a > 0.01) {
      ctx.fillStyle = "rgba(" + flash.color + "," + flash.a.toFixed(3) + ")";
      ctx.fillRect(0, 0, W, H);
    }

    // vignette
    var g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.42)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  // -------------------------------------------------------------------- loop

  var last = 0;

  function update(dt) {
    if (state === "playing") {
      speed = Math.min(MAX_SPEED, BASE_SPEED + traveled * 0.016);
      traveled += speed * dt;
      score += speed * dt * 0.02;
      scoreEl.textContent = fmt(score);

      if (keyDir !== 0) targetPx = clamp(targetPx + keyDir * dt * 1.25, 0.09, 0.91);
      px += (targetPx - px) * (1 - Math.pow(0.0001, dt));

      var rate = army > threat ? 1 : 8;
      threat += (army - threat) * (1 - Math.exp(-rate * dt));
      threat = Math.max(threat, 6 + traveled / 600);

      spawnFeatures();
      spawnScenery();
      checkFeatures();
    } else if (state === "dead") {
      traveled += speed * dt * 0.25;
      speed *= 0.985;
      if (time - deadAt > 0.85 && overlayEl.classList.contains("hidden")) {
        showGameOver();
      }
    }

    timeScale += (1 - timeScale) * Math.min(1, dt * 4);
    shake *= Math.pow(0.02, dt);
    if (flash) flash.a *= Math.pow(0.02, dt);
  }

  function frame(now) {
    var raw = Math.min(0.033, (now - last) / 1000 || 0);
    last = now;
    var dt = raw * timeScale;
    time += raw;
    if (state !== "menu") update(dt);
    render(dt);
    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------------- input

  var dragging = false;
  var lastPointerX = 0;

  function onDown(e) {
    if (state !== "playing") return;
    dragging = true;
    lastPointerX = e.clientX;
  }

  function onMove(e) {
    if (!dragging || state !== "playing") return;
    var dx = (e.clientX - lastPointerX) / laneW;
    lastPointerX = e.clientX;
    targetPx = clamp(targetPx + dx * 1.15, 0.09, 0.91);
  }

  function onUp() {
    dragging = false;
  }

  canvas.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);

  window.addEventListener("keydown", function (e) {
    if (e.key === "ArrowLeft" || e.key === "a") keyDir = -1;
    else if (e.key === "ArrowRight" || e.key === "d") keyDir = 1;
    else if ((e.key === " " || e.key === "Enter") && state !== "playing") startGame();
  });

  window.addEventListener("keyup", function (e) {
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "ArrowRight" || e.key === "d") keyDir = 0;
  });

  playBtn.addEventListener("click", function () {
    startGame();
  });

  soundBtn.addEventListener("click", function () {
    muted = !muted;
    soundBtn.classList.toggle("muted", muted);
    soundBtn.innerHTML = muted ? "&#128263;" : "&#128266;";
    try {
      localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    } catch (e) {
      /* storage unavailable */
    }
    if (!muted) sfx.coin();
  });

  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", resize);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden" && state === "playing") {
      dragging = false;
    }
  });

  // menu backdrop: idle scroll so the field is moving behind the title
  function initMenuScene() {
    traveled = 0;
    nextFeatureY = 400;
    nextSceneryY = -200;
    army = START_ARMY;
    armyEl.textContent = fmt(START_ARMY);
    spawnFeatures();
    spawnScenery();
    (function idle() {
      if (state === "menu") {
        traveled += 1.6;
        spawnFeatures();
        spawnScenery();
        while (features.length && features[0].worldY < traveled - H) features.shift();
        while (scenery.length && scenery[0].worldY < traveled - H) scenery.shift();
        requestAnimationFrame(idle);
      }
    })();
  }

  resize();
  initMenuScene();
  requestAnimationFrame(frame);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }
})();
