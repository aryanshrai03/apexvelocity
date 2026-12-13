import * as THREE from "three";
import {
  scene,
  camera,
  renderer,
  render,
  setQuality,
  tickQuality,
  tickBloom,
  setBloomBoost,
} from "./engine.js";
import {
  applyRaceEnvironment,
  applyStudioEnvironment,
  buildGarageStage,
} from "./environment.js";
import { buildCar } from "./car.js";
import { Effects } from "./particles.js";
import { Race } from "./race.js";
import { UI } from "./ui.js";
import { OrbitRig } from "./camera.js";
import { CARS, TRACKS, THEMES, GAME } from "./data.js";
import { audio } from "./audio.js";
import { createGamepad } from "./gamepad.js";
import { createPadNav } from "./padnav.js";
import { wait, storeNum, storeSet, clamp } from "./util.js";

/* ==========================================================================
   APP STATE
   ========================================================================== */

const app = {
  state: "title", // title | hub | race
  race: null,
  config: null,
  paused: false,
  fading: false,
  garage: null,
  orbit: null,
  ui: null,
};

const effects = new Effects(scene);
const keys = new Set();
const touch = { left: false, right: false, throttle: false, brake: false, nitro: false, handbrake: false };
const pad = createGamepad();
const padNav = createPadNav();

pad.onConnect = (connected, id) => {
  const el = document.getElementById("padStatus");
  if (!el) return;
  const xbox = /xbox|xinput/i.test(id || "");
  el.textContent = connected
    ? xbox ? "XBOX CONTROLLER CONNECTED" : "CONTROLLER CONNECTED"
    : "CONTROLLER NOT CONNECTED";
  el.classList.toggle("is-on", connected);
};
const clock = new THREE.Clock();
const fadeEl = document.getElementById("fade");
const loadingEl = document.getElementById("loading");

let errorShown = false;
window.addEventListener("error", (e) => {
  if (errorShown) return;
  errorShown = true;
  const label = loadingEl.querySelector(".loader-text");
  if (label) {
    label.textContent = "BOOT ERROR — " + (e.message || "UNKNOWN");
    label.style.color = "#ff8a8a";
    label.style.letterSpacing = "0.14em";
  }
});

/* ==========================================================================
   GARAGE / STUDIO
   ========================================================================== */

const featuredCar = () => CARS.find((c) => c.id === "santorini") || CARS[0];

function makeGarage() {
  const root = new THREE.Group();
  root.name = "garage";
  const stage = buildGarageStage("#ff6a2c");
  root.add(stage);
  scene.add(root);

  app.garage = { root, stage, car: null };
  mountGarageCar(featuredCar());
  app.orbit = new OrbitRig(camera);
  app.orbit.angle = 0.62;
  app.orbit.radius = 8.2;
  app.orbit.height = 2.2;
  app.orbit.autoSpeed = 0.085;
}

function mountGarageCar(spec) {
  const g = app.garage;
  if (!g) return;
  if (g.car) {
    g.root.remove(g.car.group);
    g.car.dispose();
    g.car = null;
  }
  const car = buildCar(spec, { detail: true });
  car.group.position.set(0, 0.17, 0);
  car.group.rotation.y = 0.12;
  car.setNight(0);
  g.root.add(car.group);
  g.car = car;
}

function setGarageVisible(v) {
  if (app.garage) app.garage.root.visible = v;
}

/* ==========================================================================
   SCREEN FLOW
   ========================================================================== */

function teardownRace() {
  if (!app.race) return;
  app.race.setPaused(true);
  app.race.dispose();
  app.race = null;
  app.paused = false;
  camera.far = 2600;
  camera.updateProjectionMatrix();
  setBloomBoost(0);
}

async function withFade(fn) {
  if (app.fading) return;
  app.fading = true;
  fadeEl.classList.add("is-on");
  await wait(430);
  try {
    await fn();
  } finally {
    await wait(90);
    fadeEl.classList.remove("is-on");
    app.fading = false;
  }
}

function goTitle() {
  withFade(async () => {
    teardownRace();
    app.state = "title";
    applyStudioEnvironment();
    setGarageVisible(true);
    if (app.garage && app.garage.car) {
      // the title screen always features the hero Lamborghini
      if (app.garage.car.spec.id !== featuredCar().id) {
        mountGarageCar(featuredCar());
      }
    }
    app.orbit?.reset();
    app.ui.showTitle();
    app.ui.toggleOverlay("settingsOverlay", false);
    app.ui.toggleOverlay("controlsOverlay", false);
  });
}

function goHub() {
  withFade(async () => {
    teardownRace();
    app.state = "hub";
    applyStudioEnvironment();
    setGarageVisible(true);
    if (app.garage && app.garage.car && app.garage.car.spec.id !== CARS[app.ui.carIndex].id) {
      mountGarageCar(CARS[app.ui.carIndex]);
    }
    app.ui.showHub();
    app.ui.toggleOverlay("settingsOverlay", false);
    app.ui.toggleOverlay("controlsOverlay", false);
  });
}

function startRace(selection) {
  if (app.fading) return;
  const config = {
    car: selection?.car || CARS[app.ui.carIndex],
    track: selection?.track || TRACKS[app.ui.trackIndex],
    difficulty: selection?.difficulty || app.ui.difficulty,
  };
  app.config = config;
  const mode = config.track.roam ? "roam" : "race";

  withFade(async () => {
    teardownRace();
    app.state = "race";
    app.paused = false;
    setGarageVisible(false);

    const theme = THEMES[config.track.theme] || THEMES.coast;
    applyRaceEnvironment(theme);
    camera.far = config.track.roam ? 9000 : 2600;
    camera.updateProjectionMatrix();
    audio.unlock();
    audio.setVolume(app.ui.settings.volume / 100);

    app.race = new Race({
      scene,
      camera,
      def: config.track,
      carSpec: config.car,
      mode,
      difficulty: config.difficulty,
      effects,
      events: {
        onHud: (hud) => app.ui.updateHUD(hud),
        onCountdown: (text) => app.ui.showCountdown(text),
        onMessage: (text, kind) => app.ui.showMessage(text, kind),
        onFinish: (results) => handleFinish(results),
        onDriftBank: (score) => {
          const prev = storeNum(GAME.keys.bestDrift, 0);
          if (score > prev) storeSet(GAME.keys.bestDrift, String(score));
          app.ui.setDriftBest(Math.max(prev, score));
        },
      },
    });
    app.race.rig.setMode(app.ui.settings.cam);
    app.race.rig.shakePower = app.ui.settings.shake ? 1 : 0;
    app.ui.setCameraName(app.race.rig.modes[app.race.rig.mode]);
    app.ui.showRace();
    app.ui.clearMessages();
    clock.getDelta();
  });
}

function handleFinish(results) {
  if (!results) return;
  const def = results.def;
  if (results.bestLap) {
    const key = GAME.keys.best(def.id);
    const prev = storeNum(key, null);
    if (!prev || results.bestLap < prev) storeSet(key, results.bestLap.toFixed(3));
  }
  if (results.time) {
    const key = GAME.keys.bestTotal(def.id);
    const prev = storeNum(key, null);
    if (!prev || results.time < prev) storeSet(key, results.time.toFixed(3));
  }
  app.ui.renderTrackRecord();
  app.ui.showResults(results);
}

function retryRace() {
  if (!app.config) return;
  startRace(app.config);
}

function quitToGarage() {
  app.ui.closePause();
  goHub();
}

function quitToMenu() {
  app.ui.closePause();
  goTitle();
}

/* ==========================================================================
   PAUSE
   ========================================================================== */

const pauseOverlay = () => document.getElementById("pauseOverlay");
const resultsOverlay = () => document.getElementById("resultsOverlay");
const settingsOverlay = () => document.getElementById("settingsOverlay");
const controlsOverlay = () => document.getElementById("controlsOverlay");

function pauseRace() {
  if (app.state !== "race" || !app.race || app.paused) return;
  if (resultsOverlay().classList.contains("is-open")) return;
  app.paused = true;
  app.race.setPaused(true);
  app.ui.openPause(app.race.getHud());
  audio.suspend();
}

function resumeRace() {
  if (!app.race) return;
  app.paused = false;
  app.race.setPaused(false);
  app.ui.closePause();
  audio.resume();
  clock.getDelta();
}

function togglePause() {
  if (app.paused) resumeRace();
  else pauseRace();
}

/* ==========================================================================
   SETTINGS / CALLBACKS
   ========================================================================== */

function wireUI() {
  app.ui = new UI({
    onPlay: () => goHub(),
    onBack: () => goTitle(),
    onSelectCar: (spec) => {
      if (app.state !== "race") mountGarageCar(spec);
    },
    onStartRace: (selection) => startRace(selection),
    onPause: () => pauseRace(),
    onResume: () => resumeRace(),
    onRestart: () => {
      app.ui.closePause();
      retryRace();
    },
    onQuit: () => quitToGarage(),
    onRetry: () => {
      app.ui.hideResults();
      retryRace();
    },
    onGarage: () => {
      app.ui.hideResults();
      quitToGarage();
    },
    onMenu: () => {
      app.ui.hideResults();
      quitToMenu();
    },
    onVolume: (v) => audio.setVolume(v),
    onQuality: (mode) => setQuality(mode),
    onShake: (on) => {
      if (app.race) app.race.rig.shakePower = on ? 1 : 0;
    },
    onCamera: (mode) => {
      if (app.race) {
        app.race.rig.setMode(mode);
        app.ui.setCameraName(app.race.rig.modes[mode]);
      }
    },
    onTouch: (state) => Object.assign(touch, state),
  });

  setQuality(app.ui.settings.quality);
  audio.setVolume(app.ui.settings.volume / 100);
}

/* ==========================================================================
   INPUT
   ========================================================================== */

function readInput() {
  const p = pad.actions();
  const left = keys.has("KeyA") || keys.has("ArrowLeft") || touch.left;
  const right = keys.has("KeyD") || keys.has("ArrowRight") || touch.right;
  return {
    throttle: keys.has("KeyW") || keys.has("ArrowUp") || touch.throttle || p.throttle > 0.12,
    brake: keys.has("KeyS") || keys.has("ArrowDown") || touch.brake || p.brake > 0.12,
    steer: clamp((left ? 1 : 0) - (right ? 1 : 0) + p.steer, -1, 1),
    nitro: keys.has("ShiftLeft") || keys.has("ShiftRight") || touch.nitro || p.nitro,
    handbrake: keys.has("Space") || touch.handbrake || p.handbrake,
  };
}

function cycleCamera() {
  if (app.state !== "race" || !app.race) return;
  const name = app.race.cycleCamera();
  app.ui.setCameraName(name);
  const mode = app.race.rig.mode;
  app.ui.settings.cam = mode;
  storeSet("apex.cam", String(mode));
  app.ui.syncSeg("#camSeg", "cam", String(mode));
}

/* Controller shortcuts for the same actions the keyboard has. */
let navHold = { x: 0, y: 0, t: 0 };
function stickNav(dt) {
  const s = pad.stick();
  const th = 0.55;
  const dirX = Math.abs(s.x) > th ? Math.sign(s.x) : 0;
  const dirY = Math.abs(s.y) > th ? Math.sign(s.y) : 0;
  if (dirX !== navHold.x || dirY !== navHold.y) {
    navHold = { x: dirX, y: dirY, t: 0 };
    if (dirX || dirY) return [dirX, dirY];
  } else if (dirX || dirY) {
    navHold.t += dt;
    if (navHold.t > 0.24) {
      navHold.t = 0;
      return [dirX, dirY];
    }
  }
  return [0, 0];
}

function handlePad(dt = 0.016) {
  pad.poll();
  if (!pad.connected) {
    padNav.clear();
    return;
  }
  padNav.tick();

  const resultsOpen = resultsOverlay().classList.contains("is-open");
  const driving = app.state === "race" && !app.paused && !resultsOpen;

  if (app.state === "race" && app.race && driving) {
    if (pad.edge("rs")) cycleCamera();
    if (pad.edge("ls")) app.race.respawn();
  }

  if (pad.edge("start")) {
    if (app.state === "race") {
      if (resultsOpen) {
        app.ui.hideResults();
        retryRace();
      } else if (settingsOverlay().classList.contains("is-open")) {
        app.ui.closeSettings();
      } else if (controlsOverlay().classList.contains("is-open")) {
        app.ui.toggleOverlay("controlsOverlay", false);
      } else {
        togglePause();
      }
    } else if (app.state === "title") {
      goHub();
    } else if (app.paused) {
      resumeRace();
    }
    return;
  }

  if (pad.edge("b") || pad.edge("back")) {
    if (controlsOverlay().classList.contains("is-open")) {
      app.ui.toggleOverlay("controlsOverlay", false);
    } else if (settingsOverlay().classList.contains("is-open")) {
      app.ui.closeSettings();
    } else if (app.state === "race") {
      if (resultsOpen) {
        app.ui.hideResults();
        goHub();
      } else if (app.paused) {
        resumeRace();
      }
    } else if (app.state === "hub") {
      document.getElementById("btnHubBack")?.click();
    }
    return;
  }

  /* Menu focus: d-pad or left stick moves, A selects, sliders adjust left/right. */
  const mx = pad.edge("left") ? -1 : pad.edge("right") ? 1 : 0;
  const my = pad.edge("up") ? -1 : pad.edge("down") ? 1 : 0;
  let sx = mx;
  let sy = my;
  if (!driving && !sx && !sy) {
    [sx, sy] = stickNav(dt);
  }
  if (!driving && (sx || sy)) {
    if (!(sx && padNav.adjust(sx))) padNav.move(sx, sy);
  }

  if (pad.edge("a") && !driving) {
    padNav.activate();
  }

  if (app.state === "hub" && !resultsOpen) {
    if (pad.edge("lb")) document.getElementById("carPrev")?.click();
    if (pad.edge("rb")) document.getElementById("carNext")?.click();
  }
}

function onKeyDown(e) {
  if (e.code === "Escape") {
    if (controlsOverlay().classList.contains("is-open")) {
      app.ui.toggleOverlay("controlsOverlay", false);
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (settingsOverlay().classList.contains("is-open")) {
      app.ui.closeSettings();
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (app.state === "race" && !resultsOverlay().classList.contains("is-open")) {
      togglePause();
      e.stopPropagation();
      e.preventDefault();
    }
    return;
  }

  if (e.code === "Enter" && app.state === "title" && !app.fading) {
    goHub();
    e.preventDefault();
    return;
  }

  if (e.code === "Enter" && resultsOverlay().classList.contains("is-open")) {
    app.ui.hideResults();
    retryRace();
    e.preventDefault();
    return;
  }

  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
    e.preventDefault();
  }
  keys.add(e.code);

  if (e.repeat) return;

  if (e.code === "KeyC") cycleCamera();
  if (e.code === "KeyR" && app.state === "race" && app.race && !app.paused) {
    app.race.respawn();
  }
  if ((e.code === "KeyP" || e.code === "Pause") && app.state === "race") {
    togglePause();
  }
}

function onKeyUp(e) {
  keys.delete(e.code);
}

window.addEventListener("keydown", onKeyDown, true);
window.addEventListener("keyup", onKeyUp);

function clearInput() {
  keys.clear();
  touch.left = touch.right = touch.throttle = touch.brake = touch.nitro = touch.handbrake = false;
  app.ui?.setTouchActive(false);
}

window.addEventListener("blur", () => {
  clearInput();
  if (app.state === "race" && !app.paused && !resultsOverlay().classList.contains("is-open")) {
    pauseRace();
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearInput();
    if (app.state === "race" && !app.paused && !resultsOverlay().classList.contains("is-open")) {
      pauseRace();
    }
  }
});

/* ==========================================================================
   LOOP
   ========================================================================== */

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  handlePad(dt);

  if (app.state === "race" && app.race) {
    let inp = readInput();
    if (window.__APEX_AUTOPILOT__) {
      const r = app.race;
      if (r.freeRoam) {
        inp = {
          throttle: true,
          brake: false,
          steer: 0,
          nitro: r.player.nitro > 60,
          handbrake: false,
        };
      } else {
        const aim = r.track.sampleAtDistance(r.player.distance + 24);
        const desired = Math.atan2(aim.x - r.player.x, aim.z - r.player.z);
        let diff = desired - r.player.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        inp = {
          throttle: true,
          brake: false,
          steer: clamp(diff * 2.6, -1, 1),
          nitro: r.player.nitro > 45 && Math.abs(diff) < 0.14,
          handbrake: false,
        };
      }
    }
    app.race.setInput(inp);
    app.race.update(dt);

    const p = app.race.player;
    if (pad.connected) {
      const trauma = app.race.rig.trauma || 0;
      if (trauma > 0.35) pad.rumble(Math.min(1, trauma), 0.5, 80);
      else if (p.boosting) pad.rumble(0.15, 0.6, 60);
      else if (p.drift > 0.35) pad.rumble(0.1, 0.35, 60);
    }
    setBloomBoost(clamp((p.boost || 0) * 0.8 + (p.boosting ? 0.35 : 0), 0, 1));
    tickBloom(dt);
  } else {
    if (app.orbit) {
      const title = app.state === "title";
      app.orbit.update(dt, {
        auto: true,
        radius: title ? 8.6 : 8.0,
        height: title ? 2.45 : 2.2,
        targetY: 0.92,
        screenShift: title && window.innerWidth > 980 ? 2.15 : 0,
      });
    }
    if (app.garage?.car) {
      app.garage.car.update(dt, { speed: 0, steer: 0, boost: 0, drift: 0, accel: 0 });
      app.garage.car.setNight(0);
    }
    effects.update(dt);
    setBloomBoost(0);
    tickBloom(dt);
  }

  tickQuality(dt);
  render();
  requestAnimationFrame(frame);
}

/* ==========================================================================
   BOOT
   ========================================================================== */

async function boot() {
  applyStudioEnvironment();
  makeGarage();
  wireUI();

  // unlock audio on the first real gesture
  const unlock = () => {
    audio.unlock();
    audio.setVolume(app.ui.settings.volume / 100);
  };
  window.addEventListener("pointerdown", unlock, { once: true, passive: true });
  window.addEventListener("keydown", unlock, { once: true });

  // first frame behind the loader
  render();
  try {
    await Promise.race([document.fonts.ready, wait(1200)]);
  } catch (e) {
    /* fonts are optional */
  }
  await wait(120);
  loadingEl.classList.add("is-done");

  clock.start();
  requestAnimationFrame(frame);

  window.__apex = {
    app,
    ui: app.ui,
    scene,
    camera,
    renderer,
    get race() {
      return app.race;
    },
    start: (trackIndex = 0, carIndex = 0, difficulty = "pro") => {
      app.ui.selectTrack(trackIndex);
      app.ui.selectCar(carIndex);
      app.ui.selectDifficulty(difficulty);
      startRace({
        car: CARS[carIndex],
        track: TRACKS[trackIndex],
        difficulty,
      });
    },
    startTrack: (id, carIndex = 0) => {
      const i = TRACKS.findIndex((t) => t.id === id);
      if (i >= 0) {
        app.ui.selectTrack(i);
        app.ui.selectCar(carIndex);
        startRace({ car: CARS[carIndex], track: TRACKS[i], difficulty: app.ui.difficulty });
      }
    },
    pause: pauseRace,
    resume: resumeRace,
    hub: goHub,
    title: goTitle,
  };
}

boot();
