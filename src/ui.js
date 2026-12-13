import {
  CARS,
  TRACKS,
  THEMES,
  RIVAL_LEVELS,
  GAME,
} from "./data.js";
import {
  drawTrackMap,
  fmtTime,
  fmtGap,
  ordinal,
  storeGet,
  storeSet,
  storeNum,
  trackLengthLabel,
  hexCss,
  makeCanvas,
  clamp,
} from "./util.js";
import { audio } from "./audio.js";

const $ = (id) => document.getElementById(id);

const STAT_KEYS = [
  { key: "spd", label: "TOP SPEED" },
  { key: "acc", label: "ACCELERATION" },
  { key: "grp", label: "GRIP" },
  { key: "nit", label: "NITRO" },
];

export class UI {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.carIndex = clamp(parseInt(storeGet(GAME.keys.car, "0"), 10) || 0, 0, CARS.length - 1);
    this.trackIndex = clamp(
      parseInt(storeGet(GAME.keys.track, "0"), 10) || 0,
      0,
      TRACKS.length - 1
    );
    this.difficulty =
      storeGet(GAME.keys.rivals, "pro") in RIVAL_LEVELS
        ? storeGet(GAME.keys.rivals, "pro")
        : "pro";

    this.settings = {
      volume: clamp(parseInt(storeGet(GAME.keys.volume, "80"), 10) || 0, 0, 100),
      quality: storeGet(GAME.keys.quality, "auto"),
      shake: storeGet(GAME.keys.shake, "1") === "1",
      cam: clamp(parseInt(storeGet(GAME.keys.cam || "apex.cam", "0"), 10) || 0, 0, 2),
    };

    this._messageTimer = null;
    this._countTimer = null;
    this._standKey = "";
    this._baseMap = null;
    this._mapTransform = null;
    this._mapTrack = null;
    this._lastHud = null;
    this._touch = {
      left: false,
      right: false,
      throttle: false,
      brake: false,
      nitro: false,
      handbrake: false,
    };
    this.touchActive = false;

    this.buildCarStrip();
    this.buildTrackChips();
    this.buildDifficulty();
    this.buildStatsShell();
    this.bind();
    this.applySettingsVisuals();
    this.renderCar();
    this.renderTrack();

    if (this.isTouchDevice()) {
      document.body.classList.add("touch");
    }
    window.addEventListener("touchstart", this._onFirstTouch, { once: true, passive: true });
  }

  isTouchDevice() {
    return (
      window.matchMedia("(pointer: coarse)").matches ||
      (navigator.maxTouchPoints > 0 && window.innerWidth < 1100)
    );
  }

  _onFirstTouch = () => {
    document.body.classList.add("touch");
  };

  /* ------------------------------------------------------------------ build */

  buildCarStrip() {
    const strip = $("carStrip");
    strip.innerHTML = "";
    CARS.forEach((car, i) => {
      const btn = document.createElement("button");
      btn.className = "car-chip";
      btn.style.setProperty("--chip-color", hexCss(car.accent));
      btn.dataset.index = String(i);
      btn.innerHTML = `<b>${car.name}</b><span>${car.cls} · ${car.drive}</span>`;
      btn.addEventListener("click", () => this.selectCar(i));
      strip.appendChild(btn);
    });

    const dots = $("carDots");
    dots.innerHTML = "";
    for (let i = 0; i < CARS.length; i++) {
      const dot = document.createElement("i");
      dot.dataset.index = String(i);
      dots.appendChild(dot);
    }
  }

  buildTrackChips() {
    const wrap = $("trackChips");
    wrap.innerHTML = "";
    TRACKS.forEach((track, i) => {
      const btn = document.createElement("button");
      btn.className = "track-chip" + (track.roam ? " is-roam" : "");
      btn.dataset.index = String(i);
      if (track.roam) btn.dataset.roam = "1";
      btn.textContent = track.roam ? "∞ " + track.name : track.name;
      btn.title = track.roam
        ? `${track.name} — free roam, no limits`
        : `${track.name} — ${trackLengthLabel(track)}`;
      btn.addEventListener("click", () => this.selectTrack(i));
      wrap.appendChild(btn);
    });
  }

  buildDifficulty() {
    const seg = $("difficultySeg");
    seg.innerHTML = "";
    Object.values(RIVAL_LEVELS).forEach((level) => {
      const btn = document.createElement("button");
      btn.dataset.diff = level.id;
      btn.textContent = level.label;
      btn.addEventListener("click", () => this.selectDifficulty(level.id));
      seg.appendChild(btn);
    });
    this.syncDifficulty();
  }

  buildStatsShell() {
    const grid = $("hubStats");
    grid.innerHTML = "";
    STAT_KEYS.forEach((stat) => {
      const row = document.createElement("div");
      row.className = "stat-row" + (stat.key === "nit" ? " nitro" : "");
      row.dataset.stat = stat.key;
      row.innerHTML = `<span>${stat.label}</span><div class="stat-bar"></div><b></b>`;
      const bar = row.querySelector(".stat-bar");
      for (let i = 0; i < 10; i++) bar.appendChild(document.createElement("i"));
      grid.appendChild(row);
    });
  }

  /* ----------------------------------------------------------------- events */

  bind() {
    $("btnPlay").addEventListener("click", () => this.cb.onPlay?.());
    $("btnHubBack").addEventListener("click", () => this.cb.onBack?.());
    $("carPrev").addEventListener("click", () =>
      this.selectCar((this.carIndex - 1 + CARS.length) % CARS.length)
    );
    $("carNext").addEventListener("click", () =>
      this.selectCar((this.carIndex + 1) % CARS.length)
    );
    $("btnStartRace").addEventListener("click", () => {
      this.cb.onStartRace?.({
        car: CARS[this.carIndex],
        track: TRACKS[this.trackIndex],
        difficulty: this.difficulty,
      });
    });

    $("btnSettings").addEventListener("click", () => this.openSettings());
    $("btnControls").addEventListener("click", () => this.toggleOverlay("controlsOverlay", true));
    $("btnCloseControls").addEventListener("click", () =>
      this.toggleOverlay("controlsOverlay", false)
    );
    $("btnCloseControls2").addEventListener("click", () =>
      this.toggleOverlay("controlsOverlay", false)
    );
    $("btnCloseSettings").addEventListener("click", () => this.closeSettings());

    $("btnPause").addEventListener("click", () => this.cb.onPause?.());
    $("btnResume").addEventListener("click", () => this.cb.onResume?.());
    $("btnRestart").addEventListener("click", () => this.cb.onRestart?.());
    $("btnPauseSettings").addEventListener("click", () => this.openSettings());
    $("btnQuitRace").addEventListener("click", () => this.cb.onQuit?.());

    $("btnRetry").addEventListener("click", () => this.cb.onRetry?.());
    $("btnResultsGarage").addEventListener("click", () => this.cb.onGarage?.());
    $("btnResultsMenu").addEventListener("click", () => this.cb.onMenu?.());

    // settings
    const vol = $("volumeRange");
    vol.value = String(this.settings.volume);
    $("volumeValue").textContent = vol.value;
    vol.addEventListener("input", () => {
      this.settings.volume = parseInt(vol.value, 10);
      $("volumeValue").textContent = vol.value;
      storeSet(GAME.keys.volume, vol.value);
      this.cb.onVolume?.(this.settings.volume / 100);
    });

    document.querySelectorAll("#qualitySeg button").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.settings.quality = btn.dataset.quality;
        storeSet(GAME.keys.quality, this.settings.quality);
        this.syncSeg("#qualitySeg", "quality", this.settings.quality);
        this.cb.onQuality?.(this.settings.quality);
      });
    });

    document.querySelectorAll("#shakeSeg button").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.settings.shake = btn.dataset.shake === "1";
        storeSet(GAME.keys.shake, btn.dataset.shake);
        this.syncSeg("#shakeSeg", "shake", btn.dataset.shake);
        this.cb.onShake?.(this.settings.shake);
      });
    });

    document.querySelectorAll("#camSeg button").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.settings.cam = parseInt(btn.dataset.cam, 10);
        storeSet("apex.cam", String(this.settings.cam));
        this.syncSeg("#camSeg", "cam", btn.dataset.cam);
        this.cb.onCamera?.(this.settings.cam);
      });
    });

    // generic UI sounds
    const uiRoot = document.getElementById("ui");
    uiRoot.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn || btn.disabled) return;
      if (btn.classList.contains("modal-close") || btn.classList.contains("danger")) {
        audio.back();
      } else if (
        btn.classList.contains("track-chip") ||
        btn.classList.contains("car-chip") ||
        btn.classList.contains("pager") ||
        btn.closest(".seg")
      ) {
        audio.click(760 + Math.random() * 60);
      } else if (btn.classList.contains("btn-primary")) {
        audio.startTone();
      } else {
        audio.click(620 + Math.random() * 50);
      }
    });
    let hoverAt = 0;
    uiRoot.addEventListener("pointerover", (e) => {
      const btn = e.target.closest("button");
      if (!btn || btn.disabled) return;
      const now = performance.now();
      if (now - hoverAt < 70) return;
      hoverAt = now;
      audio.hover();
    });

    // touch controls
    document.querySelectorAll("[data-touch]").forEach((btn) => {
      const action = btn.dataset.touch;
      const set = (on) => {
        if (action === "left" || action === "right") {
          this._touch[action] = on;
        } else {
          this._touch[action] = on;
        }
        btn.classList.toggle("is-down", on);
        if (on) audio.unlock();
        this.cb.onTouch?.(this._touch);
      };
      btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        btn.setPointerCapture?.(e.pointerId);
        set(true);
      });
      const off = (e) => {
        e.preventDefault();
        set(false);
      };
      btn.addEventListener("pointerup", off);
      btn.addEventListener("pointercancel", off);
      btn.addEventListener("pointerleave", (e) => {
        if (e.buttons === 0) set(false);
      });
      btn.addEventListener("contextmenu", (e) => e.preventDefault());
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if ($("controlsOverlay").classList.contains("is-open")) {
          this.toggleOverlay("controlsOverlay", false);
        } else if ($("settingsOverlay").classList.contains("is-open")) {
          this.closeSettings();
        }
      }
    });
  }

  applySettingsVisuals() {
    this.syncSeg("#qualitySeg", "quality", this.settings.quality);
    this.syncSeg("#shakeSeg", "shake", this.settings.shake ? "1" : "0");
    this.syncSeg("#camSeg", "cam", String(this.settings.cam));
    $("volumeRange").value = String(this.settings.volume);
    $("volumeValue").textContent = String(this.settings.volume);
  }

  syncSeg(selector, dataKey, value) {
    document.querySelectorAll(selector + " button").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset[dataKey] === String(value));
    });
  }

  syncDifficulty() {
    document.querySelectorAll("#difficultySeg button").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.diff === this.difficulty);
    });
  }

  /* --------------------------------------------------------------- selection */

  selectCar(index) {
    this.carIndex = (index + CARS.length) % CARS.length;
    storeSet(GAME.keys.car, this.carIndex);
    this.renderCar();
    this.cb.onSelectCar?.(CARS[this.carIndex], this.carIndex);
  }

  selectTrack(index) {
    this.trackIndex = (index + TRACKS.length) % TRACKS.length;
    storeSet(GAME.keys.track, this.trackIndex);
    this.renderTrack();
    this.cb.onSelectTrack?.(TRACKS[this.trackIndex], this.trackIndex);
  }

  selectDifficulty(id) {
    if (!RIVAL_LEVELS[id]) return;
    this.difficulty = id;
    storeSet(GAME.keys.rivals, id);
    this.syncDifficulty();
  }

  renderCar() {
    const car = CARS[this.carIndex];
    const themeAccent = car.accent;
    $("carIndex").textContent = String(this.carIndex + 1).padStart(2, "0");
    $("hubCarName").textContent = car.name;
    $("hubCarMaker").textContent = car.maker;
    $("hubCarClass").textContent = car.cls;
    $("hubCarNumber").textContent = "#" + car.number;
    $("hubCarDesc").textContent = car.desc;
    $("hubPower").textContent = car.power;
    $("hubDrive").textContent = car.drive;
    $("hubWeight").textContent = car.weight;

    document.querySelectorAll("#hubStats .stat-row").forEach((row) => {
      const key = row.dataset.stat;
      const value = car.stats[key] ?? 5;
      row.querySelector("b").textContent = String(value);
      row.querySelectorAll(".stat-bar i").forEach((seg, i) => {
        seg.classList.toggle("on", i < value);
      });
    });

    document.querySelectorAll("#carStrip .car-chip").forEach((chip, i) => {
      chip.classList.toggle("is-active", i === this.carIndex);
    });
    document.querySelectorAll("#carDots i").forEach((dot, i) => {
      dot.classList.toggle("on", i === this.carIndex);
    });
    document.documentElement.style.setProperty("--car-accent", hexCss(themeAccent));
    this.renderTrackRecord();
  }

  renderTrack() {
    const track = TRACKS[this.trackIndex];
    const theme = THEMES[track.theme] || THEMES.coast;
    const roam = !!track.roam;
    $("trackIndex").textContent = roam ? "∞" : String(this.trackIndex + 1).padStart(2, "0");
    $("hubTrackName").textContent = track.name;
    $("hubTrackLocation").textContent = track.location;
    $("hubTrackLength").textContent = roam ? "OPEN SLAB" : trackLengthLabel(track);
    $("hubTrackLaps").textContent = roam ? "NO LIMIT" : `${track.laps} LAPS`;
    $("hubTrackDesc").textContent = track.desc;
    $("hubTrackTheme").textContent = theme.label || track.subtitle;
    $("startLabel").textContent = roam ? "ENTER THE YARD" : "START ENGINE";
    $("startNote").textContent = roam
      ? "FREE ROAM · NO RIVALS · SPACE TO DRIFT · ESC TO EXIT"
      : "3 LAPS · 5 RIVALS · GRID START P4";
    const diffRow = $("difficultyRow");
    if (diffRow) diffRow.classList.toggle("is-hidden", roam);
    document.querySelectorAll("#trackChips .track-chip").forEach((chip, i) => {
      chip.classList.toggle("is-active", i === this.trackIndex);
    });

    const canvas = $("hubTrackMap");
    drawTrackMap(canvas, track, theme.accent, { glow: true, pad: 34 });
    this.renderTrackRecord();
  }

  renderTrackRecord() {
    const track = TRACKS[this.trackIndex];
    if (track.roam) {
      const best = storeNum(GAME.keys.bestDrift, 0);
      this._driftBest = Math.max(this._driftBest || 0, best);
      if ($("roamBest")) $("roamBest").textContent = Math.round(this._driftBest).toLocaleString();
      $("hubRecord").textContent = best ? Math.round(best).toLocaleString() + " PTS" : "— PTS";
      return;
    }
    const best = storeNum(GAME.keys.best(track.id), null);
    $("hubRecord").textContent = best ? fmtTime(best) : "--:--.--";
  }

  setDriftBest(score) {
    this._driftBest = Math.max(this._driftBest || 0, Math.round(score));
    if ($("roamBest")) $("roamBest").textContent = this._driftBest.toLocaleString();
  }

  renderSelection() {
    this.renderCar();
    this.renderTrack();
    this.syncDifficulty();
  }

  /* ----------------------------------------------------------------- screens */

  setScreen(name) {
    const map = { title: "screen-title", hub: "screen-hub" };
    for (const key of Object.values(map)) {
      $(key).classList.toggle("is-active", key === map[name]);
    }
    if (name !== "title" && name !== "hub") {
      $("screen-title").classList.remove("is-active");
      $("screen-hub").classList.remove("is-active");
    }
    if (name !== "race") this.hideHUD();
  }

  showTitle() {
    this.setScreen("title");
    document.body.classList.remove("is-boosting", "is-offroad", "is-nitro-active");
    this.toggleOverlay("resultsOverlay", false);
    $("pauseOverlay").classList.remove("is-open");
    $("hud").classList.remove("is-live");
    $("hud").setAttribute("aria-hidden", "true");
  }

  showHub() {
    this.setScreen("hub");
    this.renderSelection();
  }

  showRace() {
    this.setScreen("race");
    document.body.classList.remove("is-boosting", "is-offroad", "is-nitro-active");
    $("hud").classList.add("is-live");
    $("hud").setAttribute("aria-hidden", "false");
    $("pauseOverlay").classList.remove("is-open");
    $("resultsOverlay").classList.remove("is-open");
    this._standKey = "";
    this._lastHud = null;
    this._baseMap = null;
    this._mapTrack = null;
  }

  hideHUD() {
    $("hud").classList.remove("is-live");
    $("hud").setAttribute("aria-hidden", "true");
  }

  setTrackForMinimap(track) {
    if (this._mapTrack === track.id) return;
    this._mapTrack = track.id;
    const theme = THEMES[track.theme] || THEMES.coast;
    const base = makeCanvas(320, 240);
    const transform = drawTrackMap(base, track, theme.accent, { glow: true, pad: 26 });
    this._baseMap = base;
    this._mapTransform = transform;
    $("hudTrackName").textContent = track.name;
    const roamTag = $("roamTag");
    if (roamTag && track.roam) roamTag.textContent = track.name + " · FREE ROAM";
  }

  setCameraName(name) {
    $("hudCam").textContent = name;
    this.syncSeg("#camSeg", "cam", String(["CHASE", "FAR", "HOOD"].indexOf(name)));
  }

  /* --------------------------------------------------------------------- HUD */

  updateHUD(hud) {
    if (!hud) return;
    this._lastHud = hud;
    this.setTrackForMinimap(hud.def);

    $("hudPos").textContent = String(hud.position);
    $("hudTotal").textContent = "/" + hud.total;
    $("hudLap").innerHTML = `${hud.lap}<span>/${hud.laps}</span>`;
    $("hudTime").textContent = fmtTime(hud.time);
    $("hudLapTime").textContent = fmtTime(hud.lapTime);
    $("hudBestLap").textContent = hud.bestLap ? fmtTime(hud.bestLap) : "--:--.--";
    $("hudSpeed").textContent = String(Math.round(hud.speed));
    $("hudGear").textContent = String(hud.gear);

    const roam = !!hud.roam;
    $("hud").classList.toggle("is-roam", roam);
    document.body.classList.toggle("is-roam", roam);
    if (roam) {
      $("hudPos").textContent = "∞";
      $("hudTotal").textContent = "";
      $("hudLap").textContent = "FREE";
      $("hudLapLabel").textContent = "DRIVE TIME";
      $("roamTag").classList.add("is-live");
      $("driftPanel").classList.add("is-live");
    } else {
      $("roamTag").classList.remove("is-live");
      $("driftPanel").classList.remove("is-live");
      $("hudLapLabel").textContent = "LAP TIME";
    }

    const pct = clamp(hud.nitro, 0, 100);
    $("nitroPct").textContent = String(Math.round(pct));
    $("nitroFill").style.width = pct + "%";
    $("nitroFill").classList.toggle("is-low", pct < 22);
    $("nitroReady").classList.toggle("is-ready", pct > 99.5 && !hud.boosting);

    document.body.classList.toggle("is-nitro-active", !!hud.boosting);
    document.body.classList.toggle("is-boosting", !!hud.boosting);
    document.body.classList.toggle("is-offroad", !!hud.offroad);

    $("wrongWay").classList.toggle("is-live", !!hud.wrongWay);

    const drift = clamp(hud.drift || 0, 0, 1);
    const driftEl = $("driftBadge");
    const drifting = !!hud.drifting || drift > 0.22;
    driftEl.classList.toggle("is-live", drifting);
    driftEl.style.setProperty("--drift", String(drift));
    if ($("driftScore")) {
      $("driftScore").textContent = Math.round(hud.driftScore || 0).toLocaleString();
      $("driftCombo").textContent = "×" + (hud.driftCombo || 1);
      $("driftAngle").textContent = String(hud.driftAngle || 0) + "°";
      $("driftTotal").textContent = Math.round(hud.driftTotal || 0).toLocaleString();
    }
    if (roam && $("roamBest")) {
      const best = Math.max(this._driftBest || 0, hud.driftBest || 0);
      $("roamBest").textContent = Math.round(best).toLocaleString();
    }

    // standings
    if (roam) {
      if (this._standKey !== "roam") {
        this._standKey = "roam";
        $("standings").innerHTML = "";
      }
    } else {
      const key =
        hud.standings.map((s) => `${s.pos}:${s.name}:${s.lap}:${s.isPlayer ? 1 : 0}`).join("|") +
        hud.position;
      if (key !== this._standKey) {
        this._standKey = key;
        $("standings").innerHTML = hud.standings
          .map(
            (s) =>
              `<div class="stand-row${s.isPlayer ? " is-player" : ""}">` +
              `<span class="spos">${s.pos}</span>` +
              `<span class="sname">${s.name}</span>` +
              `<span class="slap">L${s.lap}</span></div>`
          )
          .join("");
      }
    }

    this.drawMinimap(hud);

    if (hud.phase === "racing" && hud.lastLap && !hud._lapShown) {
      // handled through messages
    }
  }

  drawMinimap(hud) {
    if (!this._baseMap || !this._mapTransform) return;
    const canvas = $("minimap");
    const g = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;
    g.clearRect(0, 0, W, H);
    g.drawImage(this._baseMap, 0, 0);

    const t = this._mapTransform;
    const tx = (x) => (x - t.minX) * t.scale + t.ox;
    const ty = (z) => (z - t.minZ) * t.scale + t.oy;

    for (const r of hud.racers) {
      if (r.isPlayer) continue;
      g.beginPath();
      g.arc(tx(r.x), ty(r.z), 4.5, 0, Math.PI * 2);
      g.fillStyle = "rgba(210, 225, 245, 0.55)";
      g.fill();
    }

    const p = hud.player;
    const px = tx(p.x);
    const py = ty(p.z);
    g.save();
    g.translate(px, py);
    g.shadowColor = "#ff6a2c";
    g.shadowBlur = 14;
    g.fillStyle = "#ff5a2b";
    g.beginPath();
    g.moveTo(0, -8);
    g.lineTo(6, 7);
    g.lineTo(0, 4);
    g.lineTo(-6, 7);
    g.closePath();
    g.fill();
    g.restore();
  }

  showCountdown(text) {
    const el = $("countdown");
    el.textContent = text;
    el.classList.remove("is-pop", "is-go");
    // force reflow to retrigger the animation
    void el.offsetWidth;
    if (text === "GO") {
      el.classList.add("is-pop", "is-go");
      $("hud").classList.add("is-launched");
    } else {
      el.classList.add("is-pop");
    }
    clearTimeout(this._countTimer);
    this._countTimer = setTimeout(() => {
      el.classList.remove("is-pop", "is-go");
      el.textContent = "";
    }, text === "GO" ? 1100 : 760);
  }

  showMessage(text, kind = "") {
    const el = $("centerMessage");
    el.textContent = text;
    const good = kind === "best" || kind === "go" || kind === "drift";
    el.className =
      "center-message is-live " + (good ? "good" : kind === "bad" ? "bad" : "") +
      (kind === "drift" ? " is-drift" : "");
    clearTimeout(this._messageTimer);
    const duration =
      kind === "best" || kind === "finish" || kind === "drift" ? 2200 : 1500;
    this._messageTimer = setTimeout(() => {
      el.classList.remove("is-live");
    }, duration);
  }

  openPause(hud) {
    $("pauseOverlay").classList.add("is-open");
    if (hud) {
      $("pauseTime").textContent = fmtTime(hud.time);
      $("pauseBest").textContent = hud.bestLap ? fmtTime(hud.bestLap) : "--:--.--";
    }
  }

  closePause() {
    $("pauseOverlay").classList.remove("is-open");
  }

  /* ----------------------------------------------------------------- results */

  showResults(data) {
    $("resultsOverlay").classList.add("is-open");
    this.hideHUD();
    document.body.classList.remove("is-boosting", "is-offroad", "is-nitro-active");

    const title = data.position <= 3 ? `P${data.position} PODIUM` : `P${data.position} FINISH`;
    $("resultsTitle").textContent = title;
    $("resultsSub").textContent =
      data.def.name + " · " + (data.mode === "time" ? "TIME TRIAL" : "GRAND PRIX");
    $("resultsTime").textContent = data.time ? fmtTime(data.time) : "--:--.--";
    $("resultsBest").textContent = data.bestLap ? fmtTime(data.bestLap) : "--:--.--";

    const body = $("resultsBody");
    body.innerHTML = data.rows
      .map((row) => {
        let gap = "—";
        if (row.pos > 1) {
          gap = row.gap != null ? fmtGap(row.gap) : row.finished ? "—" : "DNF";
        }
        const cls = row.isPlayer ? "is-player" : row.pos === 1 ? "is-winner" : "";
        return (
          `<tr class="${cls}">` +
          `<td>${row.pos}</td>` +
          `<td>${row.name}</td>` +
          `<td>${row.car}</td>` +
          `<td>${gap}</td>` +
          `<td>${row.time ? fmtTime(row.time) : "—"}</td>` +
          `</tr>`
        );
      })
      .join("");
  }

  hideResults() {
    $("resultsOverlay").classList.remove("is-open");
  }

  /* ------------------------------------------------------------------ modals */

  toggleOverlay(id, open) {
    $(id).classList.toggle("is-open", open);
  }

  openSettings() {
    this.toggleOverlay("settingsOverlay", true);
  }

  closeSettings() {
    this.toggleOverlay("settingsOverlay", false);
  }

  /* ------------------------------------------------------------------ helper */

  clearMessages() {
    $("centerMessage").classList.remove("is-live");
    $("countdown").classList.remove("is-pop", "is-go");
    $("countdown").textContent = "";
    document.body.classList.remove("is-boosting", "is-offroad", "is-nitro-active");
  }

  setTouchActive(active) {
    this.touchActive = active;
    if (!active) {
      this._touch = {
        left: false,
        right: false,
        throttle: false,
        brake: false,
        nitro: false,
        handbrake: false,
      };
      document.querySelectorAll("[data-touch]").forEach((b) => b.classList.remove("is-down"));
    }
  }
}
