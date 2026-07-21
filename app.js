(function () {
  const intervalInput = document.getElementById("interval");
  const unitSelect = document.getElementById("unit");
  const toggleBtn = document.getElementById("toggle");
  const testBtn = document.getElementById("test");
  const statusEl = document.getElementById("status");
  const nextEl = document.getElementById("next");

  const STORAGE_KEY = "interval-beep-settings";

  let audioCtx = null;
  let running = false;
  let nextBeepAt = 0;
  let tickTimer = null;
  let wakeLock = null;

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved && saved.value > 0) {
        intervalInput.value = saved.value;
        unitSelect.value = saved.unit;
      }
    } catch (e) {
      // ignore corrupt/missing settings
    }
  }

  function saveSettings() {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ value: intervalInput.value, unit: unitSelect.value })
    );
  }

  function getIntervalMs() {
    const value = Math.max(1, parseFloat(intervalInput.value) || 1);
    const unit = parseFloat(unitSelect.value) || 1;
    return value * unit * 1000;
  }

  function ensureAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    return audioCtx;
  }

  function beep() {
    const ctx = ensureAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);

    if (navigator.vibrate) {
      navigator.vibrate(200);
    }
  }

  async function requestWakeLock() {
    try {
      if ("wakeLock" in navigator) {
        wakeLock = await navigator.wakeLock.request("screen");
      }
    } catch (e) {
      // wake lock not available or denied; interval still works while app is in view
      wakeLock = null;
    }
  }

  function releaseWakeLock() {
    if (wakeLock) {
      wakeLock.release().catch(() => {});
      wakeLock = null;
    }
  }

  function formatCountdown(ms) {
    const totalSeconds = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    const parts = [];
    if (h) parts.push(h + "h");
    if (h || m) parts.push(m + "m");
    parts.push(s + "s");
    return parts.join(" ");
  }

  function tick() {
    const remaining = nextBeepAt - Date.now();
    if (remaining <= 0) {
      beep();
      nextBeepAt = Date.now() + getIntervalMs();
    }
    nextEl.textContent = "Next beep in " + formatCountdown(nextBeepAt - Date.now());
  }

  function start() {
    ensureAudioCtx();
    running = true;
    nextBeepAt = Date.now() + getIntervalMs();
    toggleBtn.textContent = "Stop";
    toggleBtn.classList.add("running");
    statusEl.textContent = "Running";
    intervalInput.disabled = true;
    unitSelect.disabled = true;
    saveSettings();
    requestWakeLock();
    tickTimer = setInterval(tick, 250);
    tick();
  }

  function stop() {
    running = false;
    clearInterval(tickTimer);
    tickTimer = null;
    toggleBtn.textContent = "Start";
    toggleBtn.classList.remove("running");
    statusEl.textContent = "Stopped";
    nextEl.textContent = "";
    intervalInput.disabled = false;
    unitSelect.disabled = false;
    releaseWakeLock();
  }

  toggleBtn.addEventListener("click", () => {
    if (running) {
      stop();
    } else {
      start();
    }
  });

  testBtn.addEventListener("click", () => {
    beep();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && running) {
      requestWakeLock();
    }
  });

  loadSettings();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }
})();
