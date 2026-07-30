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
  var YARD = 9;
  var SWORD_PRICE = 5;
  var GOAL = 700;
  var WALK_SPEED = 3.6;
  var PALLET_CAP = 16;

  // ---------------------------------------------------------------- viewport

  var W = 0;
  var H = 0;
  var VW = 0;
  var VH = 0;
  var scale = 1;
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
    scale = clamp(W / 315, 0.85, 2.0);
    VW = W / scale;
    VH = H / scale;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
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

  function money$(v) {
    return "$" + Math.floor(v);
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

  var carryCap = 4;
  var nextCustomerIn = 0;
  var saleRun = 0;
  var lastSaleFloat = 0;
  var scenery = [];
  var arrow = null;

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

  function makeForge(wx, wy, pallet, locked) {
    return {
      wx: wx,
      wy: wy,
      pallet: pallet,
      craftTime: 0.95,
      timer: 0,
      input: 0,
      heat: 0,
      locked: !!locked
    };
  }

  function makePallet(wx, wy) {
    return { wx: wx, wy: wy, stock: 0, locked: false };
  }

  function makePad(id, wx, wy, label, prices, apply) {
    return {
      id: id,
      wx: wx,
      wy: wy,
      label: label,
      prices: prices,
      level: 0,
      paid: 0,
      apply: apply,
      done: false
    };
  }

  function padPrice(pad) {
    return pad.prices[pad.level];
  }

  function buildWorld() {
    var palletA = makePallet(1.6, 3.3);
    var palletB = makePallet(7.0, 6.3);
    palletB.locked = true;
    pallets = [palletA, palletB];

    forges = [makeForge(1.6, 1.4, palletA, false), makeForge(7.0, 4.6, palletB, true)];

    mine = { wx: 7.2, wy: 1.0, rate: 0.85, timer: 0, pulse: 0 };

    belts = [
      { path: [{ wx: 6.6, wy: 1.05 }, { wx: 4.6, wy: 1.15 }, { wx: 2.5, wy: 1.35 }], forge: forges[0], locked: false },
      { path: [{ wx: 7.35, wy: 1.7 }, { wx: 7.3, wy: 3.1 }, { wx: 7.1, wy: 3.9 }], forge: forges[1], locked: true }
    ];

    desk = { wx: 4.0, wy: 7.85, stock: 0 };

    pads = [
      makePad("carry", 2.4, 5.9, "CARRY", [20, 50, 110], function () {
        carryCap += 2;
      }),
      makePad("forge", 0.6, 4.6, "FORGE", [30, 75, 160], function () {
        forges[0].craftTime *= 0.72;
        forges[1].craftTime *= 0.72;
      }),
      makePad("mine", 4.6, 2.5, "MINE", [25, 65, 140], function () {
        mine.rate *= 0.72;
      }),
      makePad("forge2", 6.2, 6.7, "2ND FORGE", [150], function () {
        forges[1].locked = false;
        pallets[1].locked = false;
        belts[1].locked = false;
        bakeGround();
        puff(forges[1].wx, forges[1].wy, 30, 26, "#f6d9a8", 150);
      }),
      makePad("cannon", 1.4, 6.6, "CANNONS", [260], function () {
        cannons = [
          { wx: -0.4, wy: 8.4, dir: -1 },
          { wx: 8.4, wy: 8.4, dir: 1 },
          { wx: 8.4, wy: -0.4, dir: 1 }
        ];
        puff(4, 4, 20, 30, "#ffd166", 200);
      })
    ];

    fence = [];
    for (var i = 0; i < YARD; i++) {
      fence.push({ wx: i, wy: -0.62, axis: "x" });
      fence.push({ wx: -0.62, wy: i, axis: "y" });
      fence.push({ wx: YARD - 0.38, wy: i, axis: "y" });
      // Gate gap in front of the counter.
      if (i < 3 || i > 4) fence.push({ wx: i, wy: YARD - 0.38, axis: "x" });
    }

    player = {
      wx: 4,
      wy: 5.4,
      vx: 0,
      vy: 0,
      face: 1,
      step: 0,
      carry: 0,
      pickCd: 0,
      dropCd: 0
    };

    scenery = [];
    for (var s0 = 0; s0 < 60; s0++) {
      var sx = rand(-7, YARD + 7);
      var sy = rand(-7, YARD + 7);
      // keep the yard and the path the customers walk clear
      if (sx > -1.4 && sx < YARD + 0.4 && sy > -1.4 && sy < YARD + 0.4) continue;
      if (sy > YARD - 1 && sx > 2 && sx < 8 && sy < YARD + 3.5) continue;
      scenery.push({
        wx: sx,
        wy: sy,
        kind: Math.random() < 0.55 ? "bush" : Math.random() < 0.6 ? "rock" : "tuft",
        size: rand(0.75, 1.35),
        seed: rand(0, 6.28)
      });
    }

    customers = [];
    beltGems = [];
    flights = [];
    particles = [];
    floaters = [];
    cannons = [];
    nextCustomerIn = 0.5;
  }

  // ---------------------------------------------------------------- customers

  var QUEUE = [
    { wx: 3.5, wy: 9.5 },
    { wx: 4.6, wy: 10.3 },
    { wx: 5.7, wy: 11.1 }
  ];

  function spawnCustomer() {
    if (customers.length >= QUEUE.length) return;
    customers.push({
      wx: 7.6,
      wy: 11.6,
      want: randInt(3, 6),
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
        tx = -1.5;
        ty = 11.5;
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
            var bonus = Math.round(SWORD_PRICE * 4);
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
    // Mine drops a gem onto the belt on a timer.
    mine.timer -= dt;
    mine.pulse = Math.max(0, mine.pulse - dt * 3);
    if (mine.timer <= 0) {
      mine.timer = mine.rate;
      mine.pulse = 1;
      var open = belts.filter(function (b) {
        return !b.locked && b.forge.input < 8;
      });
      if (open.length) {
        var belt = open[Math.floor(Math.random() * open.length)];
        beltGems.push({ belt: belt, t: 0 });
        sfx.gem();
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
    for (var f = 0; f < forges.length; f++) {
      var forge = forges[f];
      if (forge.locked) continue;
      forge.heat = Math.max(0, forge.heat - dt * 2);
      if (forge.input <= 0) continue;
      if (forge.pallet.stock >= PALLET_CAP) continue;
      forge.timer -= dt;
      if (forge.timer <= 0) {
        forge.timer = forge.craftTime;
        forge.input--;
        forge.heat = 1;
        sfx.clank();
        puff(forge.wx, forge.wy, 58, 5, "#ffb144", 70);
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
    }
  }

  function near(a, b, r) {
    return Math.hypot(a.wx - b.wx, a.wy - b.wy) < r;
  }

  function updatePlayerActions(dt) {
    player.pickCd -= dt;
    player.dropCd -= dt;

    // Pick up from a rack.
    if (player.carry < carryCap && player.pickCd <= 0) {
      for (var i = 0; i < pallets.length; i++) {
        var pal = pallets[i];
        if (pal.locked || pal.stock <= 0) continue;
        if (!near(player, pal, 1.05)) continue;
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
    if (player.carry > 0 && player.dropCd <= 0 && near(player, desk, 1.15)) {
      player.carry--;
      player.dropCd = 0.11;
      sold++;
      money += SWORD_PRICE;
      earned += SWORD_PRICE;
      sfx.sell(player.carry);
      saleRun += SWORD_PRICE;
      if (time - lastSaleFloat > 0.34) {
        lastSaleFloat = time;
        floater(desk.wx, desk.wy, 58, "+" + money$(saleRun), "#7ee08a", 19);
        saleRun = 0;
      }
      flyItem(
        "sword",
        { wx: player.wx, wy: player.wy, wz: carryTopZ(player.carry) },
        { wx: desk.wx, wy: desk.wy, wz: function () { return 30 + Math.min(desk.stock, 6) * 5; } },
        0.24,
        30,
        function () {
          desk.stock++;
        }
      );
      if (earned >= GOAL && state === "playing") reachGoal();
    }

    // Stand on a pad to buy.
    for (var p = 0; p < pads.length; p++) {
      var pad = pads[p];
      if (pad.done) continue;
      if (!near(player, pad, 0.85)) continue;
      var price = padPrice(pad);
      var need = price - pad.paid;
      if (need <= 0 || money <= 0) continue;
      var spend = Math.min(price / 1.4 * dt, need, money);
      money -= spend;
      pad.paid += spend;
      if (Math.random() < dt * 18) {
        sfx.tick();
        puff(pad.wx, pad.wy, 8, 1, "#7ee08a", 40);
      }
      if (pad.paid >= price - 0.001) {
        pad.paid = 0;
        pad.apply();
        pad.level++;
        pad.done = pad.level >= pad.prices.length;
        sfx.buy();
        puff(pad.wx, pad.wy, 14, 20, "#ffd166", 140);
        floater(pad.wx, pad.wy, 60, "UPGRADED!", "#ffd166", 20);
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

  function updateTask() {
    var text;
    var stock = 0;
    for (var i = 0; i < pallets.length; i++) if (!pallets[i].locked) stock += pallets[i].stock;

    var cheapest = null;
    for (var p = 0; p < pads.length; p++) {
      var pad = pads[p];
      if (pad.done) continue;
      if (money >= padPrice(pad) && (!cheapest || padPrice(pad) < padPrice(cheapest))) cheapest = pad;
    }

    if (player.carry > 0) {
      text = "Carry them to the counter";
      arrow = desk;
    } else if (cheapest) {
      text = "Stand on the " + money$(padPrice(cheapest)) + " " + cheapest.label + " pad";
      arrow = cheapest;
    } else if (stock > 0) {
      text = "Walk over the rack to grab swords";
      arrow = pallets[0].stock > 0 || pallets[1].locked ? pallets[0] : pallets[1];
    } else {
      text = "The forge is working — wait for swords";
      arrow = null;
    }

    if (taskEl.textContent !== text) taskEl.textContent = text;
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
      vx = (vx / len) * WALK_SPEED * mag;
      vy = (vy / len) * WALK_SPEED * mag;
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
  }

  function swordShape() {
    ctx.fillStyle = "#9fd8f7";
    ctx.beginPath();
    ctx.moveTo(-13, -3.4);
    ctx.lineTo(4, -3.4);
    ctx.lineTo(9.5, 0);
    ctx.lineTo(4, 3.4);
    ctx.lineTo(-13, 3.4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#e8f7ff";
    ctx.fillRect(-12, -2.6, 15, 2.1);
    ctx.fillStyle = "#ffc23a";
    ctx.fillRect(-16.5, -5.4, 4.2, 10.8);
    ctx.fillStyle = "#e0459b";
    ctx.fillRect(-21.5, -2.2, 5.5, 4.4);
    ctx.beginPath();
    ctx.arc(-22, 0, 2.6, 0, 6.2832);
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
    var count = Math.min(n, 16);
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
  var GROUND_MIN_X = -(YARD - 1) * (TW / 2) - TW / 2;
  var GROUND_MIN_Y = -TH / 2;
  var GROUND_W = (YARD - 1) * TW + TW;
  var GROUND_H = (YARD - 1) * TH + TH;

  function bakeGround() {
    var res = clamp((window.devicePixelRatio || 1) * scale, 1, 2);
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
      if (!belts[b].locked) drawBeltBase(belts[b]);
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
      if (!belts[b].locked) drawBeltTread(belts[b]);
    }
    for (var p = 0; p < pads.length; p++) {
      if (!pads[p].done) drawPad(pads[p]);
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

  function drawPad(pad) {
    var price = padPrice(pad);
    var frac = clamp(pad.paid / price, 0, 1);
    var affordable = money >= price;
    diamond(pad.wx, pad.wy, 44, 22 * GY);
    ctx.fillStyle = affordable ? "#ffe9a8" : "#f7f3e8";
    ctx.fill();
    if (affordable) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255," + (0.5 + 0.5 * Math.sin(time * 5)) + ")";
      ctx.lineWidth = 3;
      diamond(pad.wx, pad.wy, 47, 23.5 * GY);
      ctx.stroke();
      ctx.restore();
    }
    var hh = 19.5 * GY;
    diamond(pad.wx, pad.wy, 39, hh);
    ctx.fillStyle = "#8a7f6a";
    ctx.fill();
    if (frac > 0) {
      ctx.save();
      diamond(pad.wx, pad.wy, 39, hh);
      ctx.clip();
      var c = proj(pad.wx, pad.wy, 0);
      ctx.fillStyle = "#5fc96b";
      ctx.fillRect(c.x - 40, c.y + hh - 2 * hh * frac, 80, 2 * hh * frac);
      ctx.restore();
    }

    var p = proj(pad.wx, pad.wy, 0);
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    ctx.lineWidth = 3;
    ctx.font = "800 15px 'Trebuchet MS', sans-serif";
    ctx.strokeText(money$(price), p.x, p.y - 4);
    ctx.fillText(money$(price), p.x, p.y - 4);
    ctx.font = "800 9px 'Trebuchet MS', sans-serif";
    ctx.strokeText(pad.label, p.x, p.y + 9);
    ctx.fillText(pad.label, p.x, p.y + 9);
    ctx.restore();

    // chevrons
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

  function drawForge(forge) {
    if (forge.locked) return;
    shadow(forge.wx, forge.wy, 40, 20, 0.18);
    box(forge.wx, forge.wy, 0, 1.5, 1.5, 26, "#9aa1a8", "#7d848b", "#6b7278");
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

    box(forge.wx, forge.wy, 26, 1.05, 1.05, 30, "#b5673a", "#96522c", "#7f4423");
    var top = proj(forge.wx, forge.wy, 56);
    ctx.fillStyle = "#8f4f2a";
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
    if (pal.locked) return;
    shadow(pal.wx, pal.wy, 34, 17, 0.16);
    box(pal.wx, pal.wy, 0, 1.15, 1.15, 12, "#c98a4b", "#a86c37", "#8f5a2c");
    var p = proj(pal.wx, pal.wy, 12);
    stackOfSwords(p.x, p.y - 4, pal.stock, 2);
    if (pal.stock > 0) {
      badge(p.x + 26, p.y - Math.min(pal.stock, 16) * 5.4 - 12, String(pal.stock), "#2f7a3c");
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
    ctx.strokeText(money$(SWORD_PRICE), p.x, p.y + 20);
    ctx.fillStyle = "#2f7a3c";
    ctx.fillText(money$(SWORD_PRICE), p.x, p.y + 20);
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

  function drawCustomer(c) {
    var p = drawGuy(c.wx, c.wy, 0, {
      step: c.step,
      face: -1,
      body: "#dfe4ea",
      legs: "#aab3bd",
      skin: "#ffd9a8",
      hat: "#8e9aa8",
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

  function render() {
    drawGround();

    drawCount = 0;
    var i;
    for (i = 0; i < scenery.length; i++) pushDraw(scenery[i].wx + scenery[i].wy, "scenery", scenery[i]);
    for (i = 0; i < fence.length; i++) pushDraw(fence[i].wx + fence[i].wy, "fence", fence[i]);
    for (i = 0; i < forges.length; i++) {
      if (!forges[i].locked) pushDraw(forges[i].wx + forges[i].wy, "forge", forges[i]);
    }
    for (i = 0; i < pallets.length; i++) {
      if (!pallets[i].locked) pushDraw(pallets[i].wx + pallets[i].wy, "pallet", pallets[i]);
    }
    for (i = 0; i < cannons.length; i++) pushDraw(cannons[i].wx + cannons[i].wy, "cannon", cannons[i]);
    for (i = 0; i < customers.length; i++) pushDraw(customers[i].wx + customers[i].wy, "customer", customers[i]);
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
    updateCustomers(dt);
    updateFlights(dt);
    updateEffects(dt);
    updateCamera(dt);
    updateTask();

    moneyEl.textContent = Math.floor(money);
    gemsEl.textContent = gems;
    runTime += dt;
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

  function reachGoal() {
    state = "done";
    sfx.goal();
    var mins = Math.floor(runTime / 60);
    var secs = Math.floor(runTime % 60);
    finalEarnedEl.textContent = money$(earned);
    finalSoldEl.textContent = sold;
    finalTimeEl.textContent = mins + ":" + (secs < 10 ? "0" : "") + secs;
    resultEl.classList.remove("hidden");
    taglineEl.textContent = "The yard is humming. Nice work, boss.";
    playBtn.textContent = "Keep Playing";
    overlayEl.classList.remove("hidden");
  }

  function startGame() {
    ensureAudio();
    money = 0;
    earned = 0;
    gems = 0;
    sold = 0;
    runTime = 0;
    carryCap = 4;
    buildWorld();
    bakeGround();
    state = "playing";
    resultEl.classList.add("hidden");
    overlayEl.classList.add("hidden");
  }

  playBtn.addEventListener("click", function () {
    if (state === "done") {
      overlayEl.classList.add("hidden");
      state = "playing";
      return;
    }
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
    if (!muted) sfx.pick(0);
  });

  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", resize);


  resize();
  buildWorld();
  bakeGround();
  cam.x = 0;
  cam.y = (YARD - 1) * TH / 2;
  requestAnimationFrame(frame);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }
})();
