(function () {
  "use strict";

  var canvas = document.getElementById("game");
  var ctx = canvas.getContext("2d");

  var gemsEl = document.getElementById("gems");
  var moneyEl = document.getElementById("money");
  var taskEl = document.getElementById("task");
  var overlayEl = document.getElementById("overlay");
  var resultEl = document.getElementById("result");
  var taglineEl = document.getElementById("tagline");
  var finalEarnedEl = document.getElementById("finalEarned");
  var finalSoldEl = document.getElementById("finalSold");
  var finalTimeEl = document.getElementById("finalTime");
  var playBtn = document.getElementById("play");
  var soundBtn = document.getElementById("sound");
  var goalEl = document.getElementById("goalText");
  var goalBarEl = document.getElementById("goalBar");
  var resetBtn = document.getElementById("reset");

  var MUTE_KEY = "forge-yard-muted";

  // Tile diamond, in pixels. Everything in the world is measured in tiles.
  // The width:height ratio is the sine of the camera's elevation angle, so
  // 64x41 is a camera looking down at about 40 degrees.
  var TW = 64;
  var TH = 41;

  // Art was authored against a 64x32 tile (a 30 degree camera). GY stretches
  // anything lying flat on the ground -- shadows, belts, pads -- to match the
  // current angle, and Z_SCALE foreshortens heights the way a higher camera
  // would: the more you look down, the less of an object's height you see.
  var GY = TH / 32;
  var Z_SCALE = Math.cos(Math.asin(TH / TW)) / Math.cos(Math.asin(0.5));
  var YARD = 9;              // the yard grows forever via the EXPAND pad
  var PALLET_CAP = 16;
  var FORGE_TIME = 0.95;     // seconds per sword before upgrades
  var MINE_TIME = 0.85;      // seconds per gem before upgrades
  var TRUNK_Y = 0.55;        // the conveyor trunk runs along the top wall
  var SAVE_KEY = "forge-yard-save";

  // Nothing has a maximum level, so progression is multipliers rather than
  // fixed tables: prices climb geometrically and so does everything they buy.
  var carryCap = 5;
  var walkSpeed = 3.6;
  var swordPrice = 5;
  var forgeMul = 1;
  var mineMul = 1;

  // A workshop tier is the endless outer loop. Each one makes a different
  // product, starts bigger than the last and caps bigger than the last, so a
  // single yard can never inflate to something unplayable.
  var tier = 0;
  var tierMul = 1;

  var PRODUCTS = [
    { name: "SWORDS", unit: "sword" },
    { name: "SHIELDS", unit: "shield" },
    { name: "AXES", unit: "axe" },
    { name: "CROWNS", unit: "crown" },
    { name: "STAVES", unit: "staff" }
  ];

  function product() {
    return PRODUCTS[tier % PRODUCTS.length];
  }

  function startYard() {
    return 9 + tier * 2;
  }

  function maxYard() {
    return 15 + tier * 4;
  }

  // ---------------------------------------------------------------- viewport

  var W = 0;
  var H = 0;
  var VW = 0;
  var VH = 0;
  var scale = 1;
  var lastDpr = 1;
  var cam = { x: 0, y: 0 };

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    var cw = Math.round(w * dpr);
    var chh = Math.round(h * dpr);
    if (w === W && h === H && canvas.width === cw && canvas.height === chh) return;
    W = w;
    H = h;
    canvas.width = cw;
    canvas.height = chh;
    lastDpr = dpr;
    applyScale();
  }

  // Kept separate from resize() because expanding the yard changes the zoom
  // without changing the canvas size.
  function applyScale() {
    scale = clamp(W / (315 + (YARD - 9) * 24), 0.5, 2.0);
    VW = W / scale;
    VH = H / scale;
    ctx.setTransform(lastDpr * scale, 0, 0, lastDpr * scale, 0, 0);
    bakeSprites();
    bakeGround();
  }

  function proj(wx, wy, wz) {
    return {
      x: (wx - wy) * (TW / 2) - cam.x + VW / 2,
      y: (wx + wy) * (TH / 2) - (wz || 0) * Z_SCALE - cam.y + VH * 0.5
    };
  }

  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }

  function rand(a, b) {
    return a + Math.random() * (b - a);
  }

  function randInt(a, b) {
    return Math.floor(rand(a, b + 1));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // Endless upgrades mean endless digits; keep the HUD and the pads readable.
  function fmt(n) {
    var v = Math.floor(n);
    if (v < 10000) return String(v);
    var units = ["K", "M", "B", "T", "Q"];
    var u = -1;
    while (v >= 1000 && u < units.length - 1) {
      v /= 1000;
      u++;
    }
    return (v < 100 ? v.toFixed(1) : String(Math.floor(v))) + units[u];
  }

  function money$(v) {
    return "$" + fmt(v);
  }

  // ------------------------------------------------------------------- state

  var state = "menu";
  var time = 0;
  var runTime = 0;
  var money = 0;
  var earned = 0;
  var gems = 0;
  var sold = 0;

  var player = null;
  var forges = [];
  var pallets = [];
  var mine = null;
  var desk = null;
  var pads = [];
  var belts = [];
  var fence = [];
  var customers = [];
  var beltGems = [];
  var flights = [];
  var particles = [];
  var floaters = [];
  var cannons = [];

  var nextCustomerIn = 0;
  var saleRun = 0;
  var lastSaleFloat = 0;
  var scenery = [];
  var arrow = null;
  var plots = [];
  var helpers = [];
  var goalIndex = 0;
  var saveTimer = 0;
  var QUEUE = [];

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
    gain.gain.exponentialRampToValueAtTime(vol || 0.14, t0 + 0.014);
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
    for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ac.createBufferSource();
    src.buffer = buf;
    var filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = freq || 1800;
    var gain = ac.createGain();
    gain.gain.value = vol || 0.16;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    src.start();
  }

  var sfx = {
    pick: function (n) {
      tone(560 * Math.pow(1.05, Math.min(n, 10)), 0.06, "square", 0.09);
    },
    sell: function (n) {
      tone(880 * Math.pow(1.04, Math.min(n, 12)), 0.05, "square", 0.09);
      tone(1320, 0.07, "sine", 0.06, null, 0.04);
    },
    clank: function () {
      noise(0.12, 0.1, 2600);
    },
    gem: function () {
      tone(700, 0.05, "sine", 0.05);
    },
    order: function () {
      tone(660, 0.09, "square", 0.11);
      tone(880, 0.11, "square", 0.1, null, 0.08);
      tone(1180, 0.14, "square", 0.09, null, 0.17);
    },
    buy: function () {
      tone(420, 0.1, "square", 0.12);
      tone(630, 0.12, "square", 0.11, null, 0.09);
      tone(840, 0.18, "square", 0.1, null, 0.19);
      noise(0.3, 0.12, 900);
    },
    tick: function () {
      tone(1500, 0.03, "square", 0.04);
    },
    goal: function () {
      [523, 659, 784, 1046].forEach(function (f, i) {
        tone(f, 0.22, "square", 0.12, null, i * 0.12);
      });
    }
  };

  // ------------------------------------------------------------------ effects

  function puff(wx, wy, wz, n, color, power) {
    for (var i = 0; i < n; i++) {
      var a = rand(0, Math.PI * 2);
      var s = rand(0.3, 1) * (power || 90);
      particles.push({
        wx: wx,
        wy: wy,
        wz: wz || 0,
        vx: Math.cos(a) * s * 0.012,
        vy: Math.sin(a) * s * 0.012,
        vz: rand(40, 130),
        life: rand(0.3, 0.7),
        max: 0.7,
        r: rand(2, 5),
        color: color
      });
    }
  }

  function floater(wx, wy, wz, text, color, size) {
    floaters.push({
      wx: wx,
      wy: wy,
      wz: wz,
      text: text,
      color: color,
      size: size || 18,
      life: 0.85,
      max: 0.85
    });
  }

  function flyItem(kind, from, to, dur, arc, onDone) {
    flights.push({
      kind: kind,
      fx: from.wx,
      fy: from.wy,
      fz: from.wz || 0,
      target: to,
      t: 0,
      dur: dur,
      arc: arc,
      onDone: onDone
    });
  }

  // ------------------------------------------------------------------- world

  function makeForge(wx, wy, pallet) {
    return { wx: wx, wy: wy, pallet: pallet, timer: 0, input: 0, heat: 0 };
  }

  function makePallet(wx, wy) {
    return { wx: wx, wy: wy, stock: 0 };
  }

  function makePad(id, label, base, growth, apply) {
    return {
      id: id,
      label: label,
      base: base,
      growth: growth,
      level: 0,
      paid: 0,
      apply: apply,
      wx: 0,
      wy: 0
    };
  }

  // Geometric pricing is what makes the upgrades endless: every level costs a
  // fixed multiple of the last, and buys a fixed multiple of the last.
  function padPrice(pad) {
    return Math.max(1, Math.round(pad.base * Math.pow(pad.growth, pad.level)));
  }

  function builtCount() {
    var n = 0;
    for (var i = 0; i < plots.length; i++) if (plots[i].built) n++;
    return n;
  }

  // Only a couple of build sites are offered at a time: a yard full of
  // identical markers reads as clutter, not as choice.
  function plotOpen(i) {
    return !plots[i].built && i < builtCount() + 2;
  }

  // A plot's price is fixed the moment the plot appears. Deriving it from how
  // many stations you already own meant buying one silently re-priced all the
  // others, which is not how a shop works.
  function plotPriceFor(index) {
    return Math.round(130 * Math.pow(2.0, Math.max(0, index - 1)));
  }

  // ------------------------------------------------------------------ layout

  // Slot positions are absolute, so a station never moves once it is built --
  // expanding the yard only reveals more slots.
  function stationSlots() {
    var slots = [];
    var cols = Math.max(2, Math.floor((YARD - 2.2) / 2.4));
    var rows = Math.max(2, Math.floor((YARD - 3.0) / 3.0));
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        slots.push({ wx: 2.5 + c * 2.4, wy: 1.2 + r * 3.0 });
      }
    }
    return slots;
  }

  function layoutPlots() {
    var slots = stationSlots();
    for (var i = 0; i < slots.length; i++) {
      var found = false;
      for (var j = 0; j < plots.length; j++) {
        if (Math.abs(plots[j].wx - slots[i].wx) < 0.01 && Math.abs(plots[j].wy - slots[i].wy) < 0.01) {
          found = true;
          break;
        }
      }
      if (!found) {
        plots.push({
          wx: slots[i].wx,
          wy: slots[i].wy,
          built: false,
          paid: 0,
          price: plotPriceFor(plots.length)
        });
      }
    }
  }

  function layoutPads() {
    var left = [];
    var right = [];
    for (var i = 0; i < pads.length; i++) (i % 2 ? right : left).push(pads[i]);
    place(left, 0.6);
    place(right, YARD - 1.6);

    function place(list, x) {
      var top = 1.4;
      var bottom = YARD - 2.7;
      for (var k = 0; k < list.length; k++) {
        list[k].wx = x;
        list[k].wy = list.length === 1 ? (top + bottom) / 2 : top + (bottom - top) * (k / (list.length - 1));
      }
    }
  }

  function layoutFence() {
    fence = [];
    var gate = Math.round(desk.wx);
    for (var i = 0; i < YARD; i++) {
      fence.push({ wx: i, wy: -0.62, axis: "x" });
      fence.push({ wx: -0.62, wy: i, axis: "y" });
      fence.push({ wx: YARD - 0.38, wy: i, axis: "y" });
      // Gate gap in front of the counter.
      if (i < gate - 1 || i > gate + 1) fence.push({ wx: i, wy: YARD - 0.38, axis: "x" });
    }
  }

  function decorBlocked(wx, wy) {
    if (wy < 1.2) return true;
    if (Math.hypot(wx - desk.wx, wy - desk.wy) < 2.4) return true;
    if (Math.hypot(wx - mine.wx, wy - mine.wy) < 2.0) return true;
    var i;
    for (i = 0; i < plots.length; i++) {
      if (Math.hypot(wx - plots[i].wx, wy - plots[i].wy) < 1.5) return true;
      if (Math.hypot(wx - plots[i].wx, wy - (plots[i].wy + 1.6)) < 1.5) return true;
    }
    for (i = 0; i < pads.length; i++) {
      if (Math.hypot(wx - pads[i].wx, wy - pads[i].wy) < 1.3) return true;
    }
    return false;
  }

  function layoutScenery() {
    scenery = [];
    var i;
    var want = 40 + YARD * 4;
    for (i = 0; i < want; i++) {
      var sx = rand(-8, YARD + 8);
      var sy = rand(-8, YARD + 8);
      // keep the yard and the path the customers walk clear
      if (sx > -1.4 && sx < YARD + 0.4 && sy > -1.4 && sy < YARD + 0.4) continue;
      if (sy > YARD - 1 && sy < YARD + 4 && sx > desk.wx - 2.5 && sx < desk.wx + 4) continue;
      scenery.push({
        wx: sx,
        wy: sy,
        kind: Math.random() < 0.55 ? "bush" : Math.random() < 0.6 ? "rock" : "tuft",
        size: rand(0.75, 1.35),
        seed: rand(0, 6.28)
      });
    }

    // Props inside the fence where machinery leaves room, plus a ring on the
    // grass just outside it -- a small yard is packed, so without the ring
    // there would be nowhere for decoration to live.
    var kinds = ["barrel", "crate", "banner", "torch"];
    var tries = 0;
    var placed = 0;
    var wantInside = Math.round(YARD * 0.7);
    while (placed < wantInside && tries < wantInside * 14) {
      tries++;
      var dx = rand(0.6, YARD - 1.4);
      var dy = rand(1.2, YARD - 1.6);
      if (decorBlocked(dx, dy)) continue;
      scenery.push({
        wx: dx,
        wy: dy,
        kind: kinds[Math.floor(Math.random() * kinds.length)],
        size: rand(0.85, 1.15),
        seed: rand(0, 6.28)
      });
      placed++;
    }

    var ringCount = Math.round(YARD * 1.2);
    for (i = 0; i < ringCount; i++) {
      var side = i % 4;
      var along = rand(-1, YARD);
      var out = rand(1.2, 3.0);
      var rx, ry;
      if (side === 0) { rx = along; ry = -out; }
      else if (side === 1) { rx = -out; ry = along; }
      else if (side === 2) { rx = YARD - 1 + out; ry = along; }
      else { rx = along; ry = YARD - 1 + out; }
      // keep the gate and the customer queue clear
      if (ry > YARD - 2 && rx > desk.wx - 3 && rx < desk.wx + 4) continue;
      scenery.push({
        wx: rx,
        wy: ry,
        kind: kinds[Math.floor(Math.random() * kinds.length)],
        size: rand(0.8, 1.15),
        seed: rand(0, 6.28)
      });
    }
  }

  // Every forge is fed by a spur dropping off the trunk that runs along the
  // top wall, so the belt network is generated rather than hand-placed.
  function refreshBelts() {
    for (var i = 0; i < belts.length; i++) {
      var f = belts[i].forge;
      belts[i].path = [
        { wx: mine.wx - 0.6, wy: TRUNK_Y },
        { wx: f.wx, wy: TRUNK_Y },
        { wx: f.wx, wy: f.wy - 0.9 }
      ];
    }
  }

  function layout() {
    mine.wx = YARD - 1.7;
    mine.wy = 0.6;
    desk.wx = Math.floor(YARD / 2) - 0.5;
    desk.wy = YARD - 1.15;
    QUEUE = [
      { wx: desk.wx - 0.5, wy: YARD + 0.6 },
      { wx: desk.wx + 0.6, wy: YARD + 1.4 },
      { wx: desk.wx + 1.7, wy: YARD + 2.2 }
    ];
    layoutPads();
    layoutPlots();
    layoutFence();
    layoutScenery();
    refreshBelts();
  }

  function buildStation(plot) {
    var pal = makePallet(plot.wx, plot.wy + 1.6);
    var forge = makeForge(plot.wx, plot.wy, pal);
    pallets.push(pal);
    forges.push(forge);
    belts.push({ path: [], forge: forge });
    plot.built = true;
    plot.paid = 0;
    refreshBelts();
    bakeGround();
  }

  function expandYard() {
    YARD += 2;
    swordPrice *= 1.2;
    layout();
    applyScale();
    // A fresh cannon on the new corner as a trophy for expanding.
    cannons.push({ wx: YARD - 0.4, wy: -0.4, dir: 1 });
    if (cannons.length > 6) cannons.shift();
    bakeGround();
    puff(YARD / 2, YARD / 2, 20, 30, "#ffd166", 220);
  }

  // When the yard is full, the only way up is a bigger workshop: a fresh yard,
  // a new product worth far more, and a permanent multiplier.
  function newWorkshop() {
    tier++;
    tierMul *= 3;
    YARD = startYard();
    carryCap = 5;
    walkSpeed = 3.6;
    forgeMul = 1;
    mineMul = 1;
    swordPrice = 5 * tierMul;
    money = 0;
    buildWorld();
    applyScale();
    bakeSprites();
    sfx.goal();
    floater(player.wx, player.wy, 100, "NEW WORKSHOP!", "#ffd166", 26);
    save();
  }

  function addHelper() {
    helpers.push({
      wx: desk.wx + rand(-1, 1),
      wy: desk.wy - 1.2,
      carry: 0,
      state: "toRack",
      target: null,
      step: 0,
      face: 1,
      cd: 0,
      offX: rand(-0.55, 0.55),
      offY: rand(-0.45, 0.45),
      tint: helpers.length % 3
    });
  }

  function buildWorld() {
    pallets = [];
    forges = [];
    belts = [];
    plots = [];
    helpers = [];
    cannons = [];
    customers = [];
    beltGems = [];
    flights = [];
    particles = [];
    floaters = [];
    scenery = [];

    mine = { wx: 0, wy: 0, timer: 0, pulse: 0 };
    desk = { wx: 0, wy: 0, stock: 0 };

    pads = [
      makePad("carry", "CARRY", 20, 2.0, function () {
        carryCap += 2;
      }),
      makePad("forge", "FORGE", 30, 2.0, function () {
        forgeMul *= 1.1;
      }),
      makePad("mine", "MINE", 25, 2.0, function () {
        mineMul *= 1.1;
      }),
      makePad("value", "VALUE", 55, 2.0, function () {
        swordPrice *= 1.12;
        bakeSprites();
      }),
      makePad("boots", "BOOTS", 45, 2.4, function () {
        walkSpeed = Math.min(8, walkSpeed * 1.05);
      }),
      makePad("hire", "HIRE", 90, 2.3, function () {
        addHelper();
      }),
      makePad("expand", "EXPAND", 300, 3.4, function () {
        if (YARD + 2 <= maxYard()) expandYard();
        else newWorkshop();
      })
    ];

    layout();
    buildStation(plots[0]);

    player = {
      wx: desk.wx,
      wy: desk.wy - 2,
      vx: 0,
      vy: 0,
      face: 1,
      step: 0,
      carry: 0,
      pickCd: 0,
      dropCd: 0
    };

    nextCustomerIn = 0.5;
  }

  // ---------------------------------------------------------------- customers

  // Richer customers show up as the workshop tiers climb: bigger orders,
  // bigger tips, and a different look in the queue.
  var CUSTOMER_KINDS = [
    { id: "villager", body: "#dfe4ea", legs: "#aab3bd", hat: "#8e9aa8", lo: 3, hi: 6, tip: 1.0, from: 0 },
    { id: "knight", body: "#9dbdf0", legs: "#5b7fb5", hat: "#cfe0f7", lo: 5, hi: 9, tip: 1.5, from: 0 },
    { id: "merchant", body: "#e6bd7e", legs: "#b08d4e", hat: "#f7e2b4", lo: 8, hi: 13, tip: 2.2, from: 1 },
    { id: "noble", body: "#cf9ceb", legs: "#8f5cb0", hat: "#ffd75e", lo: 12, hi: 19, tip: 3.2, from: 2 }
  ];

  function pickCustomerKind() {
    var pool = [];
    for (var i = 0; i < CUSTOMER_KINDS.length; i++) {
      if (CUSTOMER_KINDS[i].from > tier) continue;
      var weight = i === 0 ? 5 : Math.max(1, 4 - i + Math.min(3, tier));
      for (var w = 0; w < weight; w++) pool.push(CUSTOMER_KINDS[i]);
    }
    return pool[Math.floor(Math.random() * pool.length)] || CUSTOMER_KINDS[0];
  }

  function spawnCustomer() {
    if (customers.length >= QUEUE.length) return;
    var kind = pickCustomerKind();
    customers.push({
      kind: kind,
      wx: YARD - 1.5,
      wy: YARD + 3.2,
      want: randInt(kind.lo, kind.hi),
      slot: customers.length,
      leaving: false,
      fade: 1,
      step: 0,
      bob: rand(0, 6.28)
    });
  }

  function updateCustomers(dt) {
    nextCustomerIn -= dt;
    if (nextCustomerIn <= 0) {
      spawnCustomer();
      nextCustomerIn = rand(2.5, 4.5);
    }

    for (var i = customers.length - 1; i >= 0; i--) {
      var c = customers[i];
      var tx, ty;
      if (c.leaving) {
        tx = -2.5;
        ty = YARD + 2.5;
        c.fade -= dt * 0.5;
        if (c.fade <= 0) {
          customers.splice(i, 1);
          for (var j = 0; j < customers.length; j++) customers[j].slot = j;
          continue;
        }
      } else {
        c.slot = Math.min(c.slot, QUEUE.length - 1);
        tx = QUEUE[c.slot].wx;
        ty = QUEUE[c.slot].wy;
      }
      var dx = tx - c.wx;
      var dy = ty - c.wy;
      var d = Math.hypot(dx, dy);
      if (d > 0.05) {
        var sp = Math.min(d, 2.2 * dt);
        c.wx += (dx / d) * sp;
        c.wy += (dy / d) * sp;
        c.step += dt * 9;
      }

      // The front customer takes swords off the counter.
      if (!c.leaving && c.slot === 0 && d < 0.2 && desk.stock > 0 && c.want > 0) {
        c.takeCd = (c.takeCd || 0) - dt;
        if (c.takeCd <= 0) {
          c.takeCd = 0.28;
          desk.stock--;
          c.want--;
          puff(desk.wx, desk.wy, 34, 3, "#bfe6ff", 60);
          if (c.want === 0) {
            var bonus = Math.round(swordPrice * 4 * (c.kind ? c.kind.tip : 1));
            money += bonus;
            earned += bonus;
            floater(c.wx, c.wy, 62, "+" + money$(bonus), "#ffd166", 22);
            puff(c.wx, c.wy, 40, 14, "#7ee08a", 120);
            sfx.order();
            c.leaving = true;
            for (var k = 0; k < customers.length; k++) {
              if (customers[k] !== c && !customers[k].leaving) customers[k].slot = Math.max(0, customers[k].slot - 1);
            }
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------- gameplay

  function palletTopZ(stock) {
    return 16 + Math.min(stock, PALLET_CAP) * 5.5;
  }

  function carryTopZ(n) {
    return 40 + n * 6;
  }

  function updateProduction(dt) {
    // The mine drops a gem onto the trunk on a timer.
    mine.timer -= dt;
    mine.pulse = Math.max(0, mine.pulse - dt * 3);
    if (mine.timer <= 0) {
      mine.timer = MINE_TIME / mineMul;
      mine.pulse = 1;
      var hungriest = null;
      for (var b = 0; b < belts.length; b++) {
        if (belts[b].forge.input >= 8) continue;
        if (!hungriest || belts[b].forge.input < hungriest.forge.input) hungriest = belts[b];
      }
      if (hungriest) {
        beltGems.push({ belt: hungriest, t: 0 });
        if (beltGems.length < 12) sfx.gem();
      }
    }

    // Gems ride the belt into a forge.
    for (var i = beltGems.length - 1; i >= 0; i--) {
      var g = beltGems[i];
      g.t += dt * 0.9;
      if (g.t >= 1) {
        g.belt.forge.input++;
        gems++;
        beltGems.splice(i, 1);
      }
    }

    // Forges turn a gem into a sword, dropped on their rack.
    var craftTime = FORGE_TIME / forgeMul;
    for (var f = 0; f < forges.length; f++) {
      var forge = forges[f];
      forge.heat = Math.max(0, forge.heat - dt * 2);
      if (forge.input <= 0) continue;
      if (forge.pallet.stock >= PALLET_CAP) continue;
      forge.timer -= dt;
      if (forge.timer <= 0) {
        forge.timer = craftTime;
        forge.input--;
        forge.heat = 1;
        if (forges.length < 5 || Math.random() < 0.4) sfx.clank();
        puff(forge.wx, forge.wy, 58, 4, "#ffb144", 70);
        spawnSword(forge);
      }
    }
  }

  function spawnSword(forge) {
    var pal = forge.pallet;
    flyItem(
      "sword",
      { wx: forge.wx, wy: forge.wy, wz: 54 },
      { wx: pal.wx, wy: pal.wy, wz: function () { return palletTopZ(pal.stock); } },
      0.42,
      40,
      function () {
        pal.stock = Math.min(PALLET_CAP, pal.stock + 1);
      }
    );
  }

  function near(a, b, r) {
    return Math.hypot(a.wx - b.wx, a.wy - b.wy) < r;
  }

  // Selling is shared: the player and every hired helper drop swords the same
  // way, so income and animation stay in one place.
  function sellSword(fromX, fromY, carryAfter, loud) {
    sold++;
    money += swordPrice;
    earned += swordPrice;
    saleRun += swordPrice;
    if (loud) sfx.sell(carryAfter);
    if (time - lastSaleFloat > 0.34) {
      lastSaleFloat = time;
      floater(desk.wx, desk.wy, 58, "+" + money$(saleRun), "#7ee08a", 19);
      saleRun = 0;
    }
    flyItem(
      "sword",
      { wx: fromX, wy: fromY, wz: carryTopZ(carryAfter) },
      { wx: desk.wx, wy: desk.wy, wz: function () { return 30 + Math.min(desk.stock, 6) * 5; } },
      0.24,
      30,
      function () {
        desk.stock++;
      }
    );
    checkGoal();
  }

  function bestRack() {
    var best = null;
    for (var i = 0; i < pallets.length; i++) {
      if (pallets[i].stock <= 0) continue;
      if (!best || pallets[i].stock > best.stock) best = pallets[i];
    }
    return best;
  }

  // Standing on a pad or an empty plot drains money into it. Progress is
  // banked, so stepping off pauses the purchase instead of losing it.
  function payInto(target, price, dt) {
    var need = price - target.paid;
    if (need <= 0 || money <= 0) return false;
    var spend = Math.min((price / 1.4) * dt, need, money);
    money -= spend;
    target.paid += spend;
    if (Math.random() < dt * 18) {
      sfx.tick();
      puff(target.wx, target.wy, 8, 1, "#7ee08a", 40);
    }
    return target.paid >= price - 0.001;
  }

  function updatePlayerActions(dt) {
    player.pickCd -= dt;
    player.dropCd -= dt;

    // Pick up from a rack.
    if (player.carry < carryCap && player.pickCd <= 0) {
      for (var i = 0; i < pallets.length; i++) {
        var pal = pallets[i];
        if (pal.stock <= 0) continue;
        if (!near(player, pal, 1.25)) continue;
        pal.stock--;
        player.pickCd = 0.09;
        var n = player.carry;
        player.carry++;
        sfx.pick(n);
        flyItem(
          "sword",
          { wx: pal.wx, wy: pal.wy, wz: palletTopZ(pal.stock) },
          { entity: player, wz: function () { return carryTopZ(n); } },
          0.22,
          26,
          null
        );
        break;
      }
    }

    // Drop at the counter.
    if (player.carry > 0 && player.dropCd <= 0 && near(player, desk, 1.6)) {
      player.carry--;
      player.dropCd = 0.11;
      sellSword(player.wx, player.wy, player.carry, true);
    }

    // Stand on a pad to buy the next level.
    for (var p = 0; p < pads.length; p++) {
      var pad = pads[p];
      if (!near(player, pad, 0.85)) continue;
      if (payInto(pad, padPrice(pad), dt)) {
        pad.paid = 0;
        pad.apply();
        pad.level++;
        sfx.buy();
        puff(pad.wx, pad.wy, 14, 20, "#ffd166", 140);
        floater(pad.wx, pad.wy, 60, pad.label + " " + (pad.level + 1), "#ffd166", 20);
        save();
      }
    }

    // Stand on an empty plot to build another forge.
    for (var q = 0; q < plots.length; q++) {
      var plot = plots[q];
      if (!plotOpen(q)) continue;
      if (!near(player, plot, 0.95)) continue;
      if (payInto(plot, plot.price, dt)) {
        buildStation(plot);
        sfx.buy();
        puff(plot.wx, plot.wy, 20, 26, "#f6d9a8", 170);
        floater(plot.wx, plot.wy, 70, "FORGE BUILT!", "#ffd166", 20);
        save();
      }
    }
  }

  function updateHelpers(dt) {
    var sp = walkSpeed * 0.8;
    for (var i = 0; i < helpers.length; i++) {
      var h = helpers[i];
      h.cd -= dt;

      var tgt;
      if (h.state === "toRack") {
        if (!h.target || h.target.stock <= 0) h.target = bestRack();
        tgt = h.target || { wx: desk.wx + 1.8, wy: desk.wy - 1.6 };
      } else {
        tgt = desk;
      }

      var dx = tgt.wx + h.offX - h.wx;
      var dy = tgt.wy + h.offY - h.wy;
      var d = Math.hypot(dx, dy);
      if (d > 0.08) {
        var m = Math.min(d, sp * dt);
        h.wx += (dx / d) * m;
        h.wy += (dy / d) * m;
        h.step += dt * 10;
        h.face = dx - dy > 0 ? 1 : -1;
      } else {
        h.step *= 0.85;
      }

      if (h.state === "toRack") {
        if (h.target && h.target.stock > 0 && h.carry < carryCap && h.cd <= 0 && near(h, h.target, 1.25)) {
          h.target.stock--;
          h.carry++;
          h.cd = 0.12;
          var pal = h.target;
          var n = h.carry - 1;
          flyItem(
            "sword",
            { wx: pal.wx, wy: pal.wy, wz: palletTopZ(pal.stock) },
            { entity: h, wz: (function (k) { return function () { return carryTopZ(k); }; })(n) },
            0.22,
            26,
            null
          );
        }
        if (h.carry >= carryCap || (h.carry > 0 && (!h.target || h.target.stock <= 0))) h.state = "toDesk";
      } else {
        if (h.carry > 0 && h.cd <= 0 && near(h, desk, 1.6)) {
          h.carry--;
          h.cd = 0.14;
          sellSword(h.wx, h.wy, h.carry, false);
        }
        if (h.carry <= 0) {
          h.state = "toRack";
          h.target = null;
        }
      }
    }
  }

  function updateFlights(dt) {
    for (var i = flights.length - 1; i >= 0; i--) {
      var fl = flights[i];
      fl.t += dt / fl.dur;
      if (fl.t >= 1) {
        if (fl.onDone) fl.onDone();
        flights.splice(i, 1);
      }
    }
  }

  function flightPos(fl) {
    var tgt = fl.target;
    var tx = tgt.entity ? tgt.entity.wx : tgt.wx;
    var ty = tgt.entity ? tgt.entity.wy : tgt.wy;
    var tz = typeof tgt.wz === "function" ? tgt.wz() : tgt.wz || 0;
    var t = clamp(fl.t, 0, 1);
    return {
      wx: lerp(fl.fx, tx, t),
      wy: lerp(fl.fy, ty, t),
      wz: lerp(fl.fz, tz, t) + Math.sin(Math.PI * t) * fl.arc
    };
  }

  function updateEffects(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.wx += p.vx * dt;
      p.wy += p.vy * dt;
      p.wz += p.vz * dt;
      p.vz -= 260 * dt;
    }
    for (var j = floaters.length - 1; j >= 0; j--) {
      var f = floaters[j];
      f.life -= dt;
      if (f.life <= 0) {
        floaters.splice(j, 1);
        continue;
      }
      f.wz += 34 * dt;
    }
  }

  // Milestones never run out: each one is a fixed multiple of the last.
  function goalTarget() {
    return Math.round(260 * Math.pow(2.15, goalIndex));
  }

  function checkGoal() {
    var target = goalTarget();
    if (earned < target) return;
    var reward = Math.round(target * 0.25);
    money += reward;
    goalIndex++;
    sfx.goal();
    floater(player.wx, player.wy, 95, "MILESTONE +" + money$(reward), "#ffd166", 24);
    puff(player.wx, player.wy, 30, 26, "#ffd166", 210);
    save();
  }

  function updateGoalHud() {
    if (!goalEl) return;
    var target = goalTarget();
    var prev = goalIndex === 0 ? 0 : Math.round(260 * Math.pow(2.15, goalIndex - 1));
    var frac = clamp((earned - prev) / Math.max(1, target - prev), 0, 1);
    goalEl.textContent = money$(earned) + " / " + money$(target);
    goalBarEl.style.width = (frac * 100).toFixed(1) + "%";
  }

  function updateTask() {
    var text;
    var stock = 0;
    var fullest = null;
    for (var i = 0; i < pallets.length; i++) {
      stock += pallets[i].stock;
      if (!fullest || pallets[i].stock > fullest.stock) fullest = pallets[i];
    }

    var cheapest = null;
    for (var p = 0; p < pads.length; p++) {
      var pad = pads[p];
      if (money >= padPrice(pad) && (!cheapest || padPrice(pad) < padPrice(cheapest))) cheapest = pad;
    }

    var plot = null;
    for (var q = 0; q < plots.length; q++) {
      if (plotOpen(q) && money >= plots[q].price) {
        plot = plots[q];
        break;
      }
    }

    if (player.carry > 0) {
      text = "Carry the " + product().unit + "s to the counter";
      arrow = desk;
    } else if (plot && (!cheapest || plot.price <= padPrice(cheapest))) {
      text = "Build a forge on the empty plot";
      arrow = plot;
    } else if (cheapest) {
      text = "Stand on the " + money$(padPrice(cheapest)) + " " + cheapest.label + " pad";
      arrow = cheapest;
    } else if (stock > 0) {
      text = "Walk over a rack to grab " + product().unit + "s";
      arrow = fullest;
    } else {
      text = (forges.length > 1 ? "The forges are working — wait for " : "The forge is working — wait for ") + product().unit + "s";
      arrow = null;
    }

    if (taskEl.textContent !== text) taskEl.textContent = text;
  }

  // ------------------------------------------------------------------- save

  function save() {
    try {
      var built = [];
      for (var i = 0; i < plots.length; i++) {
        if (plots[i].built) built.push([plots[i].wx, plots[i].wy]);
      }
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        v: 1,
        money: money,
        earned: earned,
        gems: gems,
        sold: sold,
        runTime: runTime,
        yard: YARD,
        carryCap: carryCap,
        walkSpeed: walkSpeed,
        swordPrice: swordPrice,
        forgeMul: forgeMul,
        mineMul: mineMul,
        goalIndex: goalIndex,
        tier: tier,
        tierMul: tierMul,
        helpers: helpers.length,
        pads: pads.map(function (p) { return p.level; }),
        built: built
      }));
    } catch (e) {
      /* storage unavailable */
    }
  }

  function clearSave() {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch (e) {
      /* storage unavailable */
    }
  }

  function resetProgress() {
    money = 0;
    earned = 0;
    gems = 0;
    sold = 0;
    runTime = 0;
    goalIndex = 0;
    carryCap = 5;
    walkSpeed = 3.6;
    swordPrice = 5;
    forgeMul = 1;
    mineMul = 1;
    tier = 0;
    tierMul = 1;
    YARD = 9;
  }

  function loadGame() {
    var raw = null;
    try {
      raw = localStorage.getItem(SAVE_KEY);
    } catch (e) {
      return false;
    }
    if (!raw) return false;
    var d;
    try {
      d = JSON.parse(raw);
    } catch (e) {
      return false;
    }
    if (!d || d.v !== 1) return false;

    resetProgress();
    tier = d.tier || 0;
    tierMul = d.tierMul || 1;
    YARD = d.yard || startYard();
    buildWorld();

    money = d.money || 0;
    earned = d.earned || 0;
    gems = d.gems || 0;
    sold = d.sold || 0;
    runTime = d.runTime || 0;
    carryCap = d.carryCap || 5;
    walkSpeed = d.walkSpeed || 3.6;
    swordPrice = d.swordPrice || 5;
    forgeMul = d.forgeMul || 1;
    mineMul = d.mineMul || 1;
    goalIndex = d.goalIndex || 0;
    tier = d.tier || 0;
    tierMul = d.tierMul || 1;

    var levels = d.pads || [];
    for (var i = 0; i < pads.length; i++) pads[i].level = levels[i] || 0;

    var built = d.built || [];
    for (var b = 0; b < built.length; b++) {
      for (var j = 0; j < plots.length; j++) {
        if (plots[j].built) continue;
        if (Math.abs(plots[j].wx - built[b][0]) < 0.01 && Math.abs(plots[j].wy - built[b][1]) < 0.01) {
          buildStation(plots[j]);
          break;
        }
      }
    }

    for (var h = 0; h < (d.helpers || 0); h++) addHelper();
    applyScale();
    return true;
  }

  function updateCamera(dt) {
    var target = { x: (player.wx - player.wy) * (TW / 2), y: (player.wx + player.wy) * (TH / 2) };
    // Keep the yard (and the customer queue below it) inside the view.
    var minX = -(YARD + 1) * (TW / 2);
    var maxX = (YARD + 1) * (TW / 2);
    var minY = -120;
    var maxY = (YARD * 2 + 4) * (TH / 2);

    var halfW = VW / 2;
    var halfTop = VH * 0.5;
    var halfBottom = VH * 0.5;

    var cx = maxX - minX <= VW ? (minX + maxX) / 2 : clamp(target.x, minX + halfW, maxX - halfW);
    var cy = maxY - minY <= VH ? (minY + maxY) / 2 : clamp(target.y, minY + halfTop, maxY - halfBottom);

    var k = 1 - Math.pow(0.0015, dt);
    cam.x += (cx - cam.x) * k;
    cam.y += (cy - cam.y) * k;
  }

  // ------------------------------------------------------------------- input

  var stick = { active: false, ox: 0, oy: 0, kx: 0, ky: 0, id: -1 };
  var keys = {};
  var moveX = 0;
  var moveY = 0;

  function readInput() {
    var ix = 0;
    var iy = 0;
    if (stick.active) {
      var dx = stick.kx - stick.ox;
      var dy = stick.ky - stick.oy;
      var d = Math.hypot(dx, dy);
      var maxR = 62;
      if (d > 0.001) {
        var mag = Math.min(1, d / maxR);
        if (mag > 0.14) {
          ix = (dx / d) * mag;
          iy = (dy / d) * mag;
        }
      }
    }
    if (keys.left) ix -= 1;
    if (keys.right) ix += 1;
    if (keys.up) iy -= 1;
    if (keys.down) iy += 1;
    var m = Math.hypot(ix, iy);
    if (m > 1) {
      ix /= m;
      iy /= m;
    }
    moveX = ix;
    moveY = iy;
  }

  function updatePlayer(dt) {
    readInput();
    // Screen-space input mapped back onto the isometric grid.
    var vx = moveX / (TW / 2) + moveY / (TH / 2);
    var vy = -moveX / (TW / 2) + moveY / (TH / 2);
    var len = Math.hypot(vx, vy);
    var mag = Math.hypot(moveX, moveY);
    if (len > 0.0001 && mag > 0.01) {
      vx = (vx / len) * walkSpeed * mag;
      vy = (vy / len) * walkSpeed * mag;
      player.step += dt * 11;
      if (moveX > 0.08) player.face = 1;
      else if (moveX < -0.08) player.face = -1;
    } else {
      vx = 0;
      vy = 0;
      player.step *= 0.86;
    }
    player.vx = vx;
    player.vy = vy;
    player.wx = clamp(player.wx + vx * dt, -0.3, YARD - 0.7);
    player.wy = clamp(player.wy + vy * dt, -0.3, YARD - 0.7);
  }

  canvas.addEventListener("pointerdown", function (e) {
    if (state === "menu") return;
    stick.active = true;
    stick.id = e.pointerId;
    stick.ox = e.clientX;
    stick.oy = e.clientY;
    stick.kx = e.clientX;
    stick.ky = e.clientY;
  });

  window.addEventListener("pointermove", function (e) {
    if (!stick.active || e.pointerId !== stick.id) return;
    stick.kx = e.clientX;
    stick.ky = e.clientY;
    // Let the origin trail the thumb so the stick never pins to the edge.
    var dx = stick.kx - stick.ox;
    var dy = stick.ky - stick.oy;
    var d = Math.hypot(dx, dy);
    if (d > 62) {
      stick.ox = stick.kx - (dx / d) * 62;
      stick.oy = stick.ky - (dy / d) * 62;
    }
  });

  function endStick(e) {
    if (e && e.pointerId !== stick.id) return;
    stick.active = false;
    stick.id = -1;
  }

  window.addEventListener("pointerup", endStick);
  window.addEventListener("pointercancel", endStick);

  window.addEventListener("keydown", function (e) {
    var k = e.key.toLowerCase();
    if (k === "arrowleft" || k === "a") keys.left = true;
    else if (k === "arrowright" || k === "d") keys.right = true;
    else if (k === "arrowup" || k === "w") keys.up = true;
    else if (k === "arrowdown" || k === "s") keys.down = true;
    else if ((k === " " || k === "enter") && state !== "playing") playBtn.click();
  });

  window.addEventListener("keyup", function (e) {
    var k = e.key.toLowerCase();
    if (k === "arrowleft" || k === "a") keys.left = false;
    else if (k === "arrowright" || k === "d") keys.right = false;
    else if (k === "arrowup" || k === "w") keys.up = false;
    else if (k === "arrowdown" || k === "s") keys.down = false;
  });

  // ------------------------------------------------------------------ drawing

  function diamond(wx, wy, hw, hh) {
    var c = proj(wx, wy, 0);
    ctx.beginPath();
    ctx.moveTo(c.x, c.y - hh);
    ctx.lineTo(c.x + hw, c.y);
    ctx.lineTo(c.x, c.y + hh);
    ctx.lineTo(c.x - hw, c.y);
    ctx.closePath();
  }

  function box(wx, wy, z, sx, sy, h, top, left, right) {
    var hx = sx / 2;
    var hy = sy / 2;
    var a = proj(wx - hx, wy - hy, z + h);
    var b = proj(wx + hx, wy - hy, z + h);
    var c = proj(wx + hx, wy + hy, z + h);
    var d = proj(wx - hx, wy + hy, z + h);
    var c0 = proj(wx + hx, wy + hy, z);
    var b0 = proj(wx + hx, wy - hy, z);
    var d0 = proj(wx - hx, wy + hy, z);

    ctx.fillStyle = right;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(c0.x, c0.y);
    ctx.lineTo(b0.x, b0.y);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = left;
    ctx.beginPath();
    ctx.moveTo(d.x, d.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(c0.x, c0.y);
    ctx.lineTo(d0.x, d0.y);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = top;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fill();
  }

  function shadow(wx, wy, rx, ry, alpha) {
    var p = proj(wx, wy, 0);
    ctx.fillStyle = "rgba(0,0,0," + (alpha || 0.16) + ")";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx, ry * GY, 0, 0, 6.2832);
    ctx.fill();
  }

  // Shapes that repeat dozens of times a frame (swords in a stack, fence
  // pieces, bushes) are rasterised once into small offscreen canvases and
  // blitted after that: one draw call each instead of three to six.
  var sprites = {};

  function makeSprite(w, h, ox, oy, draw) {
    var res = clamp((window.devicePixelRatio || 1) * scale, 1, 3);
    var cv = document.createElement("canvas");
    cv.width = Math.ceil(w * res);
    cv.height = Math.ceil(h * res);
    var g = cv.getContext("2d");
    g.setTransform(res, 0, 0, res, ox * res, oy * res);
    var real = ctx;
    ctx = g;
    draw();
    ctx = real;
    return { cv: cv, w: w, h: h, ox: ox, oy: oy };
  }

  // Same idea, but the shape is authored in world coordinates: park the camera
  // so that world (0,0) lands on the sprite's anchor point.
  function makeWorldSprite(w, h, ox, oy, draw) {
    var realCam = cam;
    var realVW = VW;
    var realVH = VH;
    VW = w;
    VH = h;
    // World (0,0) must land on the sprite's local origin; makeSprite is what
    // shifts that origin to the anchor point, so do not apply it twice.
    cam = { x: VW / 2, y: VH * 0.5 };
    var sp = makeSprite(w, h, ox, oy, draw);
    cam = realCam;
    VW = realVW;
    VH = realVH;
    return sp;
  }

  function blit(sp, x, y, s) {
    var k = s || 1;
    ctx.drawImage(sp.cv, x - sp.ox * k, y - sp.oy * k, sp.w * k, sp.h * k);
  }

  function bakeSprites() {
    sprites.sword = makeSprite(40, 14, 26, 7, swordShape);
    // Bounds follow the tile height so a steeper camera cannot clip the posts.
    var fh = 0.62 * TH;
    var fw = Math.ceil(0.62 * TW + 8);
    var fenceH = Math.ceil(fh + 25 + 10);
    var fenceOY = Math.ceil(fenceH - fh / 2 - 5);
    sprites.fenceX = makeWorldSprite(fw, fenceH, fw / 2, fenceOY, function () {
      fencePieceShape("x");
    });
    sprites.fenceY = makeWorldSprite(fw, fenceH, fw / 2, fenceOY, function () {
      fencePieceShape("y");
    });
    sprites.bush = makeSprite(36, 36, 18, 25, bushShape);
    sprites.rock = makeSprite(30, 30, 15, 19, rockShape);
    sprites.tuft = makeSprite(22, 18, 11, 14, tuftShape);
    sprites.barrel = makeSprite(26, 34, 13, 29, barrelShape);
    sprites.crate = makeSprite(28, 30, 14, 25, crateShape);
    sprites.banner = makeSprite(32, 50, 16, 45, bannerShape);
    sprites.torch = makeSprite(20, 46, 10, 41, torchShape);
  }

  // Swords visibly improve as the VALUE upgrade climbs, which is the cheapest
  // possible progression feedback: one repaint of one sprite.
  var SWORD_TIERS = [
    { blade: "#9fd8f7", edge: "#e8f7ff", guard: "#ffc23a", grip: "#e0459b" },
    { blade: "#cfd6de", edge: "#ffffff", guard: "#c98a4b", grip: "#7a4f2b" },
    { blade: "#ffe08a", edge: "#fff6cf", guard: "#d99a1f", grip: "#8a5a12" },
    { blade: "#9df5c6", edge: "#e6fff4", guard: "#2fa46b", grip: "#17694a" },
    { blade: "#d7b3ff", edge: "#f3e9ff", guard: "#8b5cf6", grip: "#4c2a85" }
  ];

  function swordTier() {
    var lv = 0;
    for (var i = 0; i < pads.length; i++) if (pads[i].id === "value") lv = pads[i].level;
    return Math.min(SWORD_TIERS.length - 1, Math.floor(lv / 3));
  }

  function swordShape() {
    var kit = SWORD_TIERS[swordTier()];
    var kind = tier % 5;
    if (kind === 1) shieldShape(kit);
    else if (kind === 2) axeShape(kit);
    else if (kind === 3) crownShape(kit);
    else if (kind === 4) staffShape(kit);
    else bladeShape(kit);
  }

  function bladeShape(kit) {
    ctx.fillStyle = kit.blade;
    ctx.beginPath();
    ctx.moveTo(-13, -3.4);
    ctx.lineTo(4, -3.4);
    ctx.lineTo(9.5, 0);
    ctx.lineTo(4, 3.4);
    ctx.lineTo(-13, 3.4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = kit.edge;
    ctx.fillRect(-12, -2.6, 15, 2.1);
    ctx.fillStyle = kit.guard;
    ctx.fillRect(-16.5, -5.4, 4.2, 10.8);
    ctx.fillStyle = kit.grip;
    ctx.fillRect(-21.5, -2.2, 5.5, 4.4);
    ctx.beginPath();
    ctx.arc(-22, 0, 2.6, 0, 6.2832);
    ctx.fill();
  }

  function shieldShape(kit) {
    ctx.fillStyle = kit.guard;
    ctx.beginPath();
    ctx.moveTo(-15, -6.2);
    ctx.lineTo(7, -6.2);
    ctx.quadraticCurveTo(13, 0, 7, 6.2);
    ctx.lineTo(-15, 6.2);
    ctx.quadraticCurveTo(-20, 0, -15, -6.2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = kit.blade;
    ctx.beginPath();
    ctx.moveTo(-12, -3.6);
    ctx.lineTo(5, -3.6);
    ctx.quadraticCurveTo(9, 0, 5, 3.6);
    ctx.lineTo(-12, 3.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = kit.grip;
    ctx.beginPath();
    ctx.arc(-4, 0, 2.8, 0, 6.2832);
    ctx.fill();
  }

  function axeShape(kit) {
    ctx.fillStyle = kit.grip;
    ctx.fillRect(-21, -1.9, 28, 3.8);
    ctx.fillStyle = kit.blade;
    ctx.beginPath();
    ctx.moveTo(0, -6.4);
    ctx.quadraticCurveTo(11, -6.6, 10, 0);
    ctx.quadraticCurveTo(11, 6.6, 0, 6.4);
    ctx.lineTo(2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = kit.edge;
    ctx.fillRect(1, -5, 4, 2);
    ctx.fillStyle = kit.guard;
    ctx.fillRect(-3, -5.4, 3.4, 10.8);
  }

  function crownShape(kit) {
    ctx.fillStyle = kit.guard;
    ctx.beginPath();
    ctx.moveTo(-16, 5.4);
    ctx.lineTo(12, 5.4);
    ctx.lineTo(12, -1.4);
    ctx.lineTo(7, -6.4);
    ctx.lineTo(2, -1.4);
    ctx.lineTo(-3, -6.4);
    ctx.lineTo(-8, -1.4);
    ctx.lineTo(-13, -6.4);
    ctx.lineTo(-16, -1.4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = kit.edge;
    ctx.fillRect(-16, 1.4, 28, 2.2);
    ctx.fillStyle = kit.grip;
    ctx.beginPath();
    ctx.arc(-3, 2.4, 2.2, 0, 6.2832);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(7, 2.4, 2.2, 0, 6.2832);
    ctx.fill();
  }

  function staffShape(kit) {
    ctx.fillStyle = kit.grip;
    ctx.fillRect(-21, -1.7, 30, 3.4);
    ctx.fillStyle = kit.guard;
    ctx.beginPath();
    ctx.arc(9, 0, 6.4, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = kit.blade;
    ctx.beginPath();
    ctx.arc(9, 0, 4.2, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = kit.edge;
    ctx.beginPath();
    ctx.arc(7.6, -1.4, 1.7, 0, 6.2832);
    ctx.fill();
  }

  function sword(x, y, s) {
    if (sprites.sword) {
      blit(sprites.sword, x, y, s);
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    swordShape();
    ctx.restore();
  }

  function gemSprite(x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = "#c93ec0";
    ctx.beginPath();
    ctx.moveTo(-5, -2);
    ctx.lineTo(-2.6, -6.5);
    ctx.lineTo(2.6, -6.5);
    ctx.lineTo(5, -2);
    ctx.lineTo(0, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#f193ea";
    ctx.beginPath();
    ctx.moveTo(-5, -2);
    ctx.lineTo(-2.6, -6.5);
    ctx.lineTo(2.6, -6.5);
    ctx.lineTo(5, -2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function stackOfSwords(x, y, n, spread) {
    var count = Math.min(n, 10);
    for (var i = 0; i < count; i++) {
      var off = Math.sin(i * 1.7) * (spread || 1.6);
      sword(x + off, y - i * 5.4, 1);
    }
  }

  // The yard floor never changes, so it is rendered once into an offscreen
  // canvas and blitted. Re-pathing ~140 diamonds every frame made frames long
  // enough that the compositor could present one mid-draw, which showed up on
  // phones as single-frame flashes of half-drawn ground.
  var groundCache = null;
  var GROUND_MIN_X = 0;
  var GROUND_MIN_Y = 0;
  var GROUND_W = 0;
  var GROUND_H = 0;

  function bakeGround() {
    GROUND_MIN_X = -(YARD - 1) * (TW / 2) - TW / 2;
    GROUND_MIN_Y = -TH / 2;
    GROUND_W = (YARD - 1) * TW + TW;
    GROUND_H = (YARD - 1) * TH + TH;
    var res = clamp((window.devicePixelRatio || 1) * scale, 1, 2);
    // A big yard must not turn into a huge texture: keep the cache under a
    // fixed pixel budget by dropping its resolution as the yard grows.
    var budget = 3.2e6;
    if (GROUND_W * GROUND_H * res * res > budget) {
      res = Math.max(0.6, Math.sqrt(budget / (GROUND_W * GROUND_H)));
    }
    var cv = groundCache || document.createElement("canvas");
    cv.width = Math.round(GROUND_W * res);
    cv.height = Math.round(GROUND_H * res);
    var g = cv.getContext("2d");
    g.setTransform(res, 0, 0, res, 0, 0);
    g.clearRect(0, 0, GROUND_W, GROUND_H);

    // Point the shared drawing helpers at the cache, with the camera parked so
    // that world (0,0) lands in the right place inside it.
    var realCtx = ctx;
    var realCam = cam;
    var realVW = VW;
    var realVH = VH;
    ctx = g;
    VW = GROUND_W;
    VH = GROUND_H;
    cam = { x: GROUND_MIN_X + VW / 2, y: GROUND_MIN_Y + VH * 0.5 };

    for (var x = 0; x < YARD; x++) {
      for (var y = 0; y < YARD; y++) {
        diamond(x, y, TW / 2 + 0.5, TH / 2 + 0.5);
        ctx.fillStyle = (x + y) % 2 === 0 ? "#eccb8f" : "#e6c184";
        ctx.fill();
      }
    }
    for (var b = 0; b < belts.length; b++) {
      drawBeltBase(belts[b]);
    }

    ctx = realCtx;
    cam = realCam;
    VW = realVW;
    VH = realVH;
    groundCache = cv;
  }

  function drawGround() {
    ctx.fillStyle = "#7ec850";
    ctx.fillRect(0, 0, VW, VH);

    if (groundCache) {
      ctx.drawImage(
        groundCache,
        GROUND_MIN_X - cam.x + VW / 2,
        GROUND_MIN_Y - cam.y + VH * 0.5,
        GROUND_W,
        GROUND_H
      );
    }

    for (var b = 0; b < belts.length; b++) {
      // tread marks only matter on belts you can actually see moving
      if (visible(belts[b].forge.wx, belts[b].forge.wy, 220)) drawBeltTread(belts[b]);
    }
    for (var p = 0; p < pads.length; p++) {
      if (visible(pads[p].wx, pads[p].wy)) drawPad(pads[p]);
    }
    for (var q = 0; q < plots.length; q++) {
      if (plotOpen(q) && visible(plots[q].wx, plots[q].wy)) drawPlot(plots[q]);
    }
  }

  function beltPoint(belt, t) {
    var path = belt.path;
    var span = 1 / (path.length - 1);
    var seg = Math.min(path.length - 2, Math.floor(t / span));
    var local = (t - seg * span) / span;
    return {
      wx: lerp(path[seg].wx, path[seg + 1].wx, local),
      wy: lerp(path[seg].wy, path[seg + 1].wy, local)
    };
  }

  function drawBeltBase(belt) {
    var steps = 26;
    for (var i = 0; i <= steps; i++) {
      var pt = beltPoint(belt, i / steps);
      diamond(pt.wx, pt.wy, 20, 10 * GY);
      ctx.fillStyle = i % 2 === 0 ? "#b9c0c7" : "#a7aeb5";
      ctx.fill();
    }
  }

  function drawBeltTread(belt) {
    var offset = (time * 0.35) % 0.12;
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    for (var t = offset; t < 1; t += 0.12) {
      var p = beltPoint(belt, t);
      diamond(p.wx, p.wy, 6, 3 * GY);
      ctx.fill();
    }
  }

  function padFace(wx, wy, price, paid, label, sub, affordable) {
    var frac = clamp(paid / price, 0, 1);
    diamond(wx, wy, 36, 18 * GY);
    ctx.fillStyle = affordable ? "#ffe9a8" : "#f7f3e8";
    ctx.fill();
    if (affordable) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255," + (0.5 + 0.5 * Math.sin(time * 5)) + ")";
      ctx.lineWidth = 3;
      diamond(wx, wy, 38.5, 19.3 * GY);
      ctx.stroke();
      ctx.restore();
    }

    var hh = 16 * GY;
    diamond(wx, wy, 32, hh);
    ctx.fillStyle = "#8a7f6a";
    ctx.fill();
    if (frac > 0) {
      ctx.save();
      diamond(wx, wy, 32, hh);
      ctx.clip();
      var c0 = proj(wx, wy, 0);
      ctx.fillStyle = "#5fc96b";
      ctx.fillRect(c0.x - 34, c0.y + hh - 2 * hh * frac, 68, 2 * hh * frac);
      ctx.restore();
    }

    var p = proj(wx, wy, 0);
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    ctx.lineWidth = 3;
    ctx.font = "800 14px 'Trebuchet MS', sans-serif";
    ctx.strokeText(label, p.x, p.y - 4);
    ctx.fillText(label, p.x, p.y - 4);
    ctx.font = "800 9px 'Trebuchet MS', sans-serif";
    ctx.strokeText(sub, p.x, p.y + 9);
    ctx.fillText(sub, p.x, p.y + 9);
    ctx.restore();

    var bounce = Math.sin(time * 4) * 2;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    for (var i = 0; i < 2; i++) {
      var yy = p.y - 20 - i * 7 + bounce;
      ctx.beginPath();
      ctx.moveTo(p.x - 8, yy + 5);
      ctx.lineTo(p.x, yy);
      ctx.lineTo(p.x + 8, yy + 5);
      ctx.stroke();
    }
    return p;
  }

  function padLabel(pad) {
    if (pad.id === "expand" && YARD + 2 > maxYard()) return "NEW SHOP";
    return pad.label + " Lv" + (pad.level + 1);
  }

  function drawPad(pad) {
    var price = padPrice(pad);
    padFace(pad.wx, pad.wy, price, pad.paid, money$(price), padLabel(pad), money >= price);
  }

  function drawPlot(plot) {
    var price = plot.price;
    var p = padFace(plot.wx, plot.wy, price, plot.paid, money$(price), "NEW FORGE", money >= price);
    ctx.save();
    ctx.setLineDash([7, 6]);
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 3;
    diamond(plot.wx, plot.wy, 43, 21.5 * GY);
    ctx.stroke();
    ctx.restore();
  }

  function fencePieceShape(axis) {
    var sx = axis === "x" ? 1 : 0.24;
    var sy = axis === "x" ? 0.24 : 1;
    box(0, 0, 0, sx, sy, 20, "#c98a4b", "#a86c37", "#8f5a2c");
    box(0, 0, 20, sx * 1.06, sy * 1.06, 5, "#e0a45f", "#b87a3f", "#a06834");
  }

  function drawFencePiece(f) {
    var p = proj(f.wx, f.wy, 0);
    var sp = f.axis === "x" ? sprites.fenceX : sprites.fenceY;
    if (sp) {
      blit(sp, p.x, p.y, 1);
      return;
    }
    var sx = f.axis === "x" ? 1 : 0.24;
    var sy = f.axis === "x" ? 0.24 : 1;
    box(f.wx, f.wy, 0, sx, sy, 20, "#c98a4b", "#a86c37", "#8f5a2c");
    box(f.wx, f.wy, 20, sx * 1.06, sy * 1.06, 5, "#e0a45f", "#b87a3f", "#a06834");
  }

  var FORGE_KITS = [
    { baseTop: "#9aa1a8", baseLeft: "#7d848b", baseRight: "#6b7278", stackTop: "#b5673a", stackLeft: "#96522c", stackRight: "#7f4423" },
    { baseTop: "#8f9bb0", baseLeft: "#717d92", baseRight: "#5f6a7d", stackTop: "#6f86c4", stackLeft: "#586da6", stackRight: "#47588a" },
    { baseTop: "#a89b86", baseLeft: "#8b806e", baseRight: "#74695a", stackTop: "#c9a13f", stackLeft: "#a88230", stackRight: "#8c6b26" },
    { baseTop: "#8e7fa8", baseLeft: "#72658a", baseRight: "#5e5474", stackTop: "#9a5fc4", stackLeft: "#7d4ba1", stackRight: "#653c84" }
  ];

  function drawForge(forge) {
    shadow(forge.wx, forge.wy, 40, 20, 0.18);
    var kit = FORGE_KITS[tier % FORGE_KITS.length];
    box(forge.wx, forge.wy, 0, 1.5, 1.5, 26, kit.baseTop, kit.baseLeft, kit.baseRight);
    // fire mouths
    var f0 = proj(forge.wx, forge.wy, 10);
    var glow = 0.5 + forge.heat * 0.5;
    ctx.fillStyle = "rgba(255," + Math.round(120 + 80 * glow) + ",40," + (0.75 + 0.25 * glow) + ")";
    ctx.beginPath();
    ctx.ellipse(f0.x - 15, f0.y + 6, 6, 8, 0, 0, 6.2832);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(f0.x + 15, f0.y + 6, 6, 8, 0, 0, 6.2832);
    ctx.fill();

    box(forge.wx, forge.wy, 26, 1.05, 1.05, 30, kit.stackTop, kit.stackLeft, kit.stackRight);
    var top = proj(forge.wx, forge.wy, 56);
    ctx.fillStyle = kit.stackRight;
    ctx.beginPath();
    ctx.ellipse(top.x, top.y, 20, 10 * GY, 0, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = forge.heat > 0.2 ? "#ffe27a" : "#f5b942";
    ctx.beginPath();
    ctx.ellipse(top.x, top.y, 14, 7 * GY, 0, 0, 6.2832);
    ctx.fill();
  }

  function drawMine() {
    shadow(mine.wx, mine.wy, 38, 19, 0.18);
    box(mine.wx, mine.wy, 0, 1.5, 1.5, 16, "#b0b7bd", "#8f979e", "#7c848b");
    var p = proj(mine.wx, mine.wy, 16);
    var pulse = 1 + mine.pulse * 0.25;
    gemSprite(p.x - 13, p.y - 9, 1.9 * pulse);
    gemSprite(p.x + 12, p.y - 6, 1.6 * pulse);
    gemSprite(p.x - 1, p.y - 19, 2.3 * pulse);
  }

  function drawPallet(pal) {
    shadow(pal.wx, pal.wy, 34, 17, 0.16);
    box(pal.wx, pal.wy, 0, 1.15, 1.15, 12, "#c98a4b", "#a86c37", "#8f5a2c");
    var p = proj(pal.wx, pal.wy, 12);
    stackOfSwords(p.x, p.y - 4, pal.stock, 2);
    if (pal.stock > 0) {
      badge(p.x + 26, p.y - Math.min(pal.stock, 10) * 5.4 - 12, fmt(pal.stock), "#2f7a3c");
    }
  }

  function drawDesk() {
    shadow(desk.wx, desk.wy, 44, 20, 0.18);
    box(desk.wx, desk.wy, 0, 1.7, 1.0, 24, "#d9a05b", "#b57f42", "#9a6a36");
    box(desk.wx, desk.wy, 24, 1.85, 1.12, 5, "#f0c489", "#c99457", "#ad7c47");
    var p = proj(desk.wx, desk.wy, 29);
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "800 15px 'Trebuchet MS', sans-serif";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.strokeText(money$(swordPrice), p.x, p.y + 20);
    ctx.fillStyle = "#2f7a3c";
    ctx.fillText(money$(swordPrice), p.x, p.y + 20);
    ctx.restore();
    stackOfSwords(p.x, p.y - 4, desk.stock, 2);
  }

  function badge(x, y, text, color) {
    ctx.save();
    ctx.font = "800 13px 'Trebuchet MS', sans-serif";
    var w = Math.max(24, ctx.measureText(text).width + 14);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    roundRect(x - w / 2, y - 9, w, 20, 10);
    ctx.fill();
    ctx.fillStyle = color;
    roundRect(x - w / 2 + 1.5, y - 7.5, w - 3, 17, 8.5);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y + 1.5);
    ctx.restore();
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

  function drawGuy(wx, wy, z, opts) {
    var bob = Math.abs(Math.sin(opts.step)) * 3;
    var p = proj(wx, wy, z + bob);
    var face = opts.face || 1;
    shadow(wx, wy, 13, 6.5, 0.2);

    ctx.save();
    ctx.globalAlpha = opts.alpha === undefined ? 1 : opts.alpha;

    // cape
    if (opts.cape) {
      ctx.fillStyle = "#e2483c";
      ctx.beginPath();
      ctx.moveTo(p.x - face * 3, p.y - 26);
      ctx.lineTo(p.x - face * 14, p.y - 2);
      ctx.lineTo(p.x + face * 2, p.y - 4);
      ctx.closePath();
      ctx.fill();
    }

    // legs
    ctx.fillStyle = opts.legs;
    var swing = Math.sin(opts.step) * 3.5;
    ctx.fillRect(p.x - 6, p.y - 9 + Math.max(0, swing), 5, 9);
    ctx.fillRect(p.x + 1, p.y - 9 + Math.max(0, -swing), 5, 9);

    // body
    ctx.fillStyle = opts.body;
    roundRect(p.x - 9, p.y - 26, 18, 19, 6);
    ctx.fill();

    // head
    ctx.fillStyle = opts.skin;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 33, 8.5, 0, 6.2832);
    ctx.fill();
    // helmet / hair
    ctx.fillStyle = opts.hat;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 35, 8.6, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(p.x - 8.6, p.y - 36, 17.2, 3);

    ctx.restore();
    return p;
  }

  function drawPlayer() {
    var p = drawGuy(player.wx, player.wy, 0, {
      step: player.step,
      face: player.face,
      body: "#f5c518",
      legs: "#e0a800",
      skin: "#ffd9a8",
      hat: "#9fd8f7",
      cape: true
    });
    if (player.carry > 0) {
      stackOfSwords(p.x, p.y - 44, player.carry, 2.2);
      badge(p.x + 26, p.y - 46 - Math.min(player.carry, 16) * 5.4, player.carry + "/" + carryCap, "#23324a");
    }
  }

  var HELPER_KIT = [
    { body: "#5ac8f5", legs: "#2f9ad1", hat: "#ffd75e" },
    { body: "#b98ef5", legs: "#8b5cc9", hat: "#ffe9a8" },
    { body: "#f58ea8", legs: "#c96a83", hat: "#cfe8ff" }
  ];

  function drawHelper(h) {
    var kit = HELPER_KIT[h.tint % HELPER_KIT.length];
    var p = drawGuy(h.wx, h.wy, 0, {
      step: h.step,
      face: h.face,
      body: kit.body,
      legs: kit.legs,
      skin: "#ffd9a8",
      hat: kit.hat,
      cape: false
    });
    if (h.carry > 0) stackOfSwords(p.x, p.y - 44, h.carry, 2.2);
  }

  function drawCustomer(c) {
    var kind = c.kind || CUSTOMER_KINDS[0];
    var p = drawGuy(c.wx, c.wy, 0, {
      step: c.step,
      face: -1,
      body: kind.body,
      legs: kind.legs,
      skin: "#ffd9a8",
      hat: kind.hat,
      cape: false,
      alpha: clamp(c.fade, 0, 1)
    });
    if (!c.leaving && c.want > 0 && c.slot === 0) {
      var bx = p.x;
      var by = p.y - 58 + Math.sin(time * 3 + c.bob) * 2;
      ctx.save();
      ctx.globalAlpha = clamp(c.fade, 0, 1);
      ctx.fillStyle = "#fff";
      roundRect(bx - 26, by - 15, 52, 30, 12);
      ctx.fill();
      ctx.fillStyle = "#23324a";
      ctx.beginPath();
      ctx.moveTo(bx - 5, by + 13);
      ctx.lineTo(bx + 5, by + 13);
      ctx.lineTo(bx, by + 21);
      ctx.closePath();
      ctx.fill();
      sword(bx - 6, by, 0.62);
      ctx.fillStyle = "#23324a";
      ctx.font = "800 17px 'Trebuchet MS', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(c.want), bx + 15, by + 1);
      ctx.restore();
    }
  }

  function tuftShape() {
    ctx.strokeStyle = "#5aa93a";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    for (var i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 5, 0);
      ctx.lineTo(i * 7, -11);
      ctx.stroke();
    }
  }

  function rockShape() {
    ctx.fillStyle = "rgba(0,0,0,0.14)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 6 * GY, 0, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = "#9aa3ab";
    ctx.beginPath();
    ctx.ellipse(0, -6, 12, 9, 0, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = "#b6bec5";
    ctx.beginPath();
    ctx.ellipse(-3, -9, 7, 5, 0, 0, 6.2832);
    ctx.fill();
  }

  function barrelShape() {
    ctx.fillStyle = "rgba(0,0,0,0.16)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 9, 4.5 * GY, 0, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = "#a2652f";
    roundRect(-8, -22, 16, 22, 5);
    ctx.fill();
    ctx.fillStyle = "#c07c3c";
    roundRect(-8, -22, 8, 22, 5);
    ctx.fill();
    ctx.fillStyle = "#7d4a1f";
    ctx.fillRect(-8, -17, 16, 2.6);
    ctx.fillRect(-8, -8, 16, 2.6);
    ctx.fillStyle = "#d9954f";
    ctx.beginPath();
    ctx.ellipse(0, -22, 8, 3.6, 0, 0, 6.2832);
    ctx.fill();
  }

  function crateShape() {
    ctx.fillStyle = "rgba(0,0,0,0.16)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 10, 5 * GY, 0, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = "#b3762f";
    ctx.fillRect(-10, -18, 20, 18);
    ctx.fillStyle = "#cf8f43";
    ctx.fillRect(-10, -18, 10, 18);
    ctx.fillStyle = "#8a5620";
    ctx.fillRect(-10, -18, 20, 2.4);
    ctx.fillRect(-10, -2.4, 20, 2.4);
    ctx.beginPath();
    ctx.moveTo(-9, -3.5);
    ctx.lineTo(9, -16.5);
    ctx.lineTo(9, -14);
    ctx.lineTo(-9, -1);
    ctx.closePath();
    ctx.fill();
  }

  function bannerShape() {
    ctx.fillStyle = "rgba(0,0,0,0.16)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 7, 3.5 * GY, 0, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = "#8a5620";
    ctx.fillRect(-1.8, -40, 3.6, 40);
    ctx.fillStyle = "#c8443c";
    ctx.beginPath();
    ctx.moveTo(1.8, -39);
    ctx.lineTo(14, -39);
    ctx.lineTo(14, -19);
    ctx.lineTo(7.9, -24);
    ctx.lineTo(1.8, -19);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#ffd75e";
    ctx.beginPath();
    ctx.arc(7.9, -31, 3.2, 0, 6.2832);
    ctx.fill();
  }

  function torchShape() {
    ctx.fillStyle = "rgba(0,0,0,0.16)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 6, 3 * GY, 0, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = "#7d4a1f";
    ctx.fillRect(-2, -30, 4, 30);
    ctx.fillStyle = "#5d5f63";
    roundRect(-4.5, -35, 9, 7, 3);
    ctx.fill();
    ctx.fillStyle = "#f5811f";
    ctx.beginPath();
    ctx.ellipse(0, -38, 5, 7, 0, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = "#ffd75e";
    ctx.beginPath();
    ctx.ellipse(0, -39, 2.6, 4.2, 0, 0, 6.2832);
    ctx.fill();
  }

  function bushShape() {
    ctx.fillStyle = "rgba(0,0,0,0.14)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 6 * GY, 0, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = "#3f8f36";
    ctx.beginPath();
    ctx.ellipse(0, -9, 15, 12, 0, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = "#57a83f";
    ctx.beginPath();
    ctx.ellipse(-4, -13, 9, 7, 0, 0, 6.2832);
    ctx.fill();
  }

  function drawScenery(sc) {
    var p = proj(sc.wx, sc.wy, 0);
    var sp = sprites[sc.kind];
    if (sp) blit(sp, p.x, p.y, sc.size);
  }

  function drawArrow() {
    if (!arrow) return;
    var ring = proj(arrow.wx, arrow.wy, 0);
    var pulse = 0.5 + 0.5 * Math.sin(time * 4);
    ctx.save();
    ctx.strokeStyle = "rgba(74,163,255," + (0.5 + pulse * 0.45) + ")";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(ring.x, ring.y, 30 + pulse * 6, (15 + pulse * 3) * GY, 0, 0, 6.2832);
    ctx.stroke();
    ctx.restore();

    var bounce = Math.abs(Math.sin(time * 3)) * 7;
    var p = proj(arrow.wx, arrow.wy, 52 + bounce);
    ctx.save();
    ctx.fillStyle = "#4aa3ff";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y + 16);
    ctx.lineTo(p.x - 14, p.y - 4);
    ctx.lineTo(p.x - 6, p.y - 4);
    ctx.lineTo(p.x - 6, p.y - 18);
    ctx.lineTo(p.x + 6, p.y - 18);
    ctx.lineTo(p.x + 6, p.y - 4);
    ctx.lineTo(p.x + 14, p.y - 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawCannon(cn) {
    shadow(cn.wx, cn.wy, 26, 13, 0.18);
    box(cn.wx, cn.wy, 0, 0.9, 0.9, 22, "#c9cdd2", "#a8adb3", "#8f959b");
    var p = proj(cn.wx, cn.wy, 22);
    ctx.fillStyle = "#4a5158";
    roundRect(p.x - 18 * cn.dir, p.y - 16, 30, 13, 6);
    ctx.fill();
    ctx.fillStyle = "#f5a623";
    ctx.fillRect(p.x - 4, p.y - 17, 6, 15);
  }

  function drawFlight(fl) {
    var pos = flightPos(fl);
    var p = proj(pos.wx, pos.wy, pos.wz);
    if (fl.kind === "sword") sword(p.x, p.y, 1);
    else gemSprite(p.x, p.y, 1.6);
  }

  function drawBeltGems() {
    for (var i = 0; i < beltGems.length; i++) {
      var g = beltGems[i];
      var pt = beltPoint(g.belt, clamp(g.t, 0, 1));
      var p = proj(pt.wx, pt.wy, 8);
      gemSprite(p.x, p.y, 1.7);
    }
  }

  function drawEffects() {
    for (var i = 0; i < particles.length; i++) {
      var pt = particles[i];
      var p = proj(pt.wx, pt.wy, pt.wz);
      ctx.globalAlpha = clamp(pt.life / pt.max, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, pt.r, 0, 6.2832);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (var j = 0; j < floaters.length; j++) {
      var f = floaters[j];
      var fp = proj(f.wx, f.wy, f.wz);
      ctx.globalAlpha = clamp((f.life / f.max) * 1.6, 0, 1);
      ctx.font = "800 " + f.size + "px 'Trebuchet MS', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(0,0,0,0.45)";
      ctx.strokeText(f.text, fp.x, fp.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, fp.x, fp.y);
    }
    ctx.globalAlpha = 1;
  }

  function drawStick() {
    if (!stick.active) return;
    var ox = stick.ox / scale;
    var oy = stick.oy / scale;
    var kx = stick.kx / scale;
    var ky = stick.ky / scale;
    var dx = kx - ox;
    var dy = ky - oy;
    var d = Math.hypot(dx, dy);
    var maxR = 62;
    if (d > maxR) {
      kx = ox + (dx / d) * maxR;
      ky = oy + (dy / d) * maxR;
    }
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(ox, oy, maxR, 0, 6.2832);
    ctx.fill();
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.arc(kx, ky, 26, 0, 6.2832);
    ctx.fill();
    ctx.restore();
  }

  // Draw list is pooled and keyed by kind: building 80 closures per frame was
  // pure garbage for the collector to chase.
  var drawList = [];
  var drawCount = 0;

  function pushDraw(d, kind, ref) {
    var item = drawList[drawCount];
    if (!item) {
      item = { d: 0, kind: "", ref: null };
      drawList[drawCount] = item;
    }
    item.d = d;
    item.kind = kind;
    item.ref = ref;
    drawCount++;
  }

  function byDepth(a, b) {
    return a.d - b.d;
  }

  // A grown yard is mostly off-camera, so anything outside the view is skipped
  // before it ever reaches the draw list.
  function visible(wx, wy, margin) {
    var m = margin || 90;
    var sx = (wx - wy) * (TW / 2) - cam.x + VW / 2;
    if (sx < -m || sx > VW + m) return false;
    var sy = (wx + wy) * (TH / 2) - cam.y + VH * 0.5;
    return sy > -m * 2 && sy < VH + m;
  }

  function render() {
    drawGround();

    drawCount = 0;
    var i;
    for (i = 0; i < scenery.length; i++) {
      if (visible(scenery[i].wx, scenery[i].wy)) pushDraw(scenery[i].wx + scenery[i].wy, "scenery", scenery[i]);
    }
    for (i = 0; i < fence.length; i++) {
      if (visible(fence[i].wx, fence[i].wy)) pushDraw(fence[i].wx + fence[i].wy, "fence", fence[i]);
    }
    for (i = 0; i < forges.length; i++) {
      if (visible(forges[i].wx, forges[i].wy, 130)) pushDraw(forges[i].wx + forges[i].wy, "forge", forges[i]);
    }
    for (i = 0; i < pallets.length; i++) {
      if (visible(pallets[i].wx, pallets[i].wy, 150)) pushDraw(pallets[i].wx + pallets[i].wy, "pallet", pallets[i]);
    }
    for (i = 0; i < cannons.length; i++) {
      if (visible(cannons[i].wx, cannons[i].wy)) pushDraw(cannons[i].wx + cannons[i].wy, "cannon", cannons[i]);
    }
    for (i = 0; i < helpers.length; i++) {
      if (visible(helpers[i].wx, helpers[i].wy)) pushDraw(helpers[i].wx + helpers[i].wy, "helper", helpers[i]);
    }
    for (i = 0; i < customers.length; i++) {
      if (visible(customers[i].wx, customers[i].wy)) pushDraw(customers[i].wx + customers[i].wy, "customer", customers[i]);
    }
    pushDraw(mine.wx + mine.wy, "mine", mine);
    pushDraw(desk.wx + desk.wy, "desk", desk);
    pushDraw(player.wx + player.wy + 0.01, "player", player);

    drawList.length = drawCount;
    drawList.sort(byDepth);

    for (i = 0; i < drawCount; i++) {
      var it = drawList[i];
      switch (it.kind) {
        case "scenery": drawScenery(it.ref); break;
        case "fence": drawFencePiece(it.ref); break;
        case "forge": drawForge(it.ref); break;
        case "pallet": drawPallet(it.ref); break;
        case "cannon": drawCannon(it.ref); break;
        case "helper": drawHelper(it.ref); break;
        case "customer": drawCustomer(it.ref); break;
        case "mine": drawMine(); break;
        case "desk": drawDesk(); break;
        case "player": drawPlayer(); break;
      }
    }

    drawBeltGems();
    for (i = 0; i < flights.length; i++) drawFlight(flights[i]);
    if (state === "playing") drawArrow();
    drawEffects();
    drawStick();
  }

  // -------------------------------------------------------------------- loop

  var last = 0;

  function update(dt) {
    updatePlayer(dt);
    updateProduction(dt);
    updatePlayerActions(dt);
    updateHelpers(dt);
    updateCustomers(dt);
    updateFlights(dt);
    updateEffects(dt);
    updateCamera(dt);
    updateTask();
    updateGoalHud();

    moneyEl.textContent = fmt(money);
    gemsEl.textContent = fmt(gems);
    runTime += dt;

    saveTimer -= dt;
    if (saveTimer <= 0) {
      saveTimer = 5;
      save();
    }
  }

  function frame(now) {
    var dt = Math.min(0.033, (now - last) / 1000 || 0);
    last = now;
    time += dt;
    if (state === "playing" || state === "done") update(dt);
    else {
      updateProduction(dt);
      updateFlights(dt);
      updateEffects(dt);
      updateCamera(dt);
    }
    render();
    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------------- flow

  function startPlaying() {
    ensureAudio();
    state = "playing";
    overlayEl.classList.add("hidden");
  }

  function newYard() {
    clearSave();
    resetProgress();
    buildWorld();
    applyScale();
    cam.x = 0;
    cam.y = (YARD - 1) * TH / 2;
  }

  playBtn.addEventListener("click", startPlaying);

  if (resetBtn) {
    resetBtn.addEventListener("click", function () {
      newYard();
      startPlaying();
    });
  }

  soundBtn.addEventListener("click", function () {
    muted = !muted;
    soundBtn.classList.toggle("muted", muted);
    soundBtn.innerHTML = muted ? "&#128263;" : "&#128266;";
    try {
      localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    } catch (e) {
      /* storage unavailable */
    }
    if (!muted) sfx.pick(0);
  });

  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", resize);





  resize();
  if (!loadGame()) {
    resetProgress();
    buildWorld();
    bakeGround();
  }
  cam.x = 0;
  cam.y = (YARD - 1) * TH / 2;
  updateGoalHud();
  moneyEl.textContent = fmt(money);
  gemsEl.textContent = fmt(gems);
  if (earned > 0) {
    taglineEl.textContent = "Your yard is where you left it.";
    playBtn.textContent = "Continue";
    finalEarnedEl.textContent = money$(earned);
    finalSoldEl.textContent = fmt(sold);
    finalTimeEl.textContent = YARD + " x " + YARD;
    resultEl.classList.remove("hidden");
    if (resetBtn) resetBtn.classList.remove("hidden");
  }

  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") save();
  });

  requestAnimationFrame(frame);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }
})();
