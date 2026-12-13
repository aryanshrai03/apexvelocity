import * as THREE from "three";
import { buildTrack, buildYard, disposeTrack } from "./track.js";
import { buildCity } from "./city.js";
import { buildCar } from "./car.js";
import { Rival } from "./ai.js";
import { carPhysics, CARS, AI_DRIVERS, RIVAL_LEVELS, GAME } from "./data.js";
import { clamp, mod, damp, fmtTime, fmtGap } from "./util.js";
import { audio } from "./audio.js";
import { CameraRig } from "./camera.js";
import { followSun } from "./environment.js";

const TOTAL_LAPS = 3;

export class Race {
  constructor({ scene, camera, def, carSpec, mode = "race", difficulty = "pro", effects, events = {} }) {
    this.scene = scene;
    this.def = def;
    this.carSpec = carSpec;
    this.mode = mode;
    this.freeRoam = mode === "roam" || !!def.roam;
    this.level = RIVAL_LEVELS[difficulty] || RIVAL_LEVELS.pro;
    this.effects = effects;
    this.events = events;
    this.laps = def.laps || TOTAL_LAPS;

    this.group = new THREE.Group();
    this.group.name = "race";
    scene.add(this.group);

    this.track = def.id === "downtown" ? buildCity(def) : this.freeRoam ? buildYard(def) : buildTrack(def);
    this.group.add(this.track.group);

    this.phys = carPhysics(carSpec);
    this.rig = new CameraRig(camera);
    this.rig.shakePower = 1;

    this.time = 0;
    this.countdown = 3.0;
    this._countN = 3;
    this.phase = "countdown";
    this.finishTimer = 0;
    this._wasBoosting = false;
    this._wallCd = 0;
    this._collideCd = 0;
    this._hudAccum = 0;
    this._padFlash = 0;

    this.input = { throttle: false, brake: false, steer: 0, nitro: false, handbrake: false, cam: false };

    /* ---- grid / free-roam start ---- */
    let px, pz, pyaw, startSample;
    if (this.freeRoam) {
      const s = this.track.start;
      px = s.x;
      pz = s.z;
      pyaw = s.yaw;
      startSample = s.sample;
      this.playerLane = 0;
      this.playerGap = 0;
    } else {
      this.playerLane = 3.7;
      this.playerGap = 26;
      const smp = this.track.sampleAtDistance(-this.playerGap);
      px = smp.x + smp.nx * this.playerLane;
      pz = smp.z + smp.nz * this.playerLane;
      pyaw = Math.atan2(smp.tx, smp.tz);
      startSample = smp;
    }

    const playerCar = buildCar(carSpec, { detail: true });
    this.group.add(playerCar.group);
    playerCar.group.position.set(px, 0, pz);
    playerCar.group.rotation.y = pyaw;

    this.player = {
      isPlayer: true,
      name: "YOU",
      spec: carSpec,
      car: playerCar,
      x: px,
      z: pz,
      yaw: pyaw,
      vx: 0,
      vz: 0,
      speed: 0,
      lateral: 0,
      sample: startSample,
      idx: startSample.idx || 0,
      prevS: startSample.progress || 0,
      distance: this.freeRoam ? 0 : -this.playerGap,
      nitro: 100,
      boost: 0,
      boosting: false,
      drift: 0,
      drifting: false,
      slip: 0,
      slipAbs: 0,
      driftChain: 0,
      driftMultiplier: 1,
      driftHoldTime: 0,
      driftGrace: 0,
      driftKick: 0,
      driftTotal: 0,
      bestDrift: 0,
      skidAccum: 0,
      prevHandbrake: false,
      offroad: false,
      finished: false,
      finishTime: null,
      lapsDone: 0,
      lapStart: 0,
      lapTimes: [],
      bestLap: null,
      lastLap: null,
      accelVis: 0,
      steerAmount: 0,
    };

    this.rivals = [];
    this.racers = [this.player];

    if (this.track.bindPlayer) this.track.bindPlayer(this.player, this);

    if (mode === "race" && !this.freeRoam) {
      const slots = [
        { gap: 6, lane: -3.7 },
        { gap: 12, lane: 3.7 },
        { gap: 20, lane: -3.7 },
        { gap: 36, lane: -3.7 },
        { gap: 42, lane: 3.7 },
      ];
      const choices = CARS.filter((c) => c.id !== carSpec.id && !c.limitKmh);
      for (let i = 0; i < 5; i++) {
        const spec = choices[i % choices.length];
        const rival = new Rival({
          name: AI_DRIVERS[i % AI_DRIVERS.length],
          spec,
          track: this.track,
          lane: slots[i].lane,
          gridGap: slots[i].gap,
          level: this.level,
        });
        const car = buildCar(spec, { detail: false });
        this.group.add(car.group);
        car.group.position.set(rival.x, 0, rival.z);
        car.group.rotation.y = rival.yaw;
        rival.car = car;
        rival.finished = false;
        rival.finishTime = null;
        rival.isPlayer = false;
        rival.speed = 0;
        rival.brakeVis = 0;
        rival.steerVis = 0;
        this.rivals.push(rival);
        this.racers.push(rival);
      }
    }

    this.track.setStartLights(0);
    this.rig.snap();
    this.rig.update(0.016, this.player, {
      phase: this.freeRoam ? "racing" : "countdown",
      track: this.track,
    });

    if (this.freeRoam) {
      this.phase = "racing";
      this.countdown = 0;
      this.events.onHud?.(this.getHud());
      this.events.onCountdown?.("GO");
      this.events.onMessage?.("FREE ROAM  ·  DROP THE HANDBRAKE", "go");
      audio.startRace();
    } else {
      this.events.onHud?.(this.getHud());
      this.events.onCountdown?.("3");
      this.track.setStartLights(2);
      audio.startRace();
    }
  }

  /* ------------------------------------------------------------------ input */

  setInput(partial) {
    Object.assign(this.input, partial);
  }

  cycleCamera() {
    return this.rig.nextMode();
  }

  setPaused(p) {
    this.paused = p;
  }

  respawn() {
    if (this.phase !== "racing" && this.phase !== "finishing") return;
    const st = this.player;
    if (this.freeRoam) {
      const s = this.track.start;
      st.x = s.x;
      st.z = s.z;
      st.yaw = s.yaw;
      st.vx = 0;
      st.vz = 0;
      st.lateral = 0;
      st.sample = s.sample;
      st.distance = 0;
      st.drift = 0;
      st.drifting = false;
      st.driftChain = 0;
      st.driftHoldTime = 0;
      st.driftMultiplier = 1;
      st.boosting = false;
      this.effects.skidBreak();
      this.rig.snap();
      this.effects.wave(st.x, 0.4, st.z, 0x8fefff, 0.35);
      this.events.onMessage?.("BACK TO THE LINE", "info");
      return;
    }
    let bestIdx = 0;
    let bestD = Infinity;
    const pts = this.track.samples;
    for (let i = 0; i < pts.length; i++) {
      const dx = pts[i].x - st.x;
      const dz = pts[i].z - st.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    const smp = this.track.sampleAtDistance(bestIdx * this.track.segLen);
    st.idx = bestIdx;
    st.x = smp.x;
    st.z = smp.z;
    st.yaw = Math.atan2(smp.tx, smp.tz);
    st.vx = 0;
    st.vz = 0;
    st.lateral = 0;
    st.prevS = smp.progress;
    st.sample = smp;
    st.drift = 0;
    st.boosting = false;
    this.rig.snap();
    this.effects.wave(st.x, 0.4, st.z, 0x8fefff, 0.35);
    this.events.onMessage?.("RESET TO TRACK", "info");
  }

  /* ------------------------------------------------------------------ loop */

  update(dt) {
    if (this.paused) return;
    dt = Math.min(dt, 1 / 20);
    this.track.update(dt);
    this.effects.update(dt);
    this._wallCd = Math.max(0, this._wallCd - dt);
    this._collideCd = Math.max(0, this._collideCd - dt);

    if (this.phase === "countdown") {
      this._updateCountdown(dt);
    } else if (this.phase === "racing" || this.phase === "finishing") {
      this.time += dt;
      this._updatePlayerPhysics(dt);
      this._updateRivals(dt);
      this._checkCollisions(dt);
      this._updateLapLogic();
      this._updateWorldVisuals(dt);
      this._updateEffects(dt);
      this._checkFinish(dt);

      if (this.phase === "finishing") {
        this.finishTimer -= dt;
        if (this.finishTimer <= 0) {
          this.phase = "finished";
          this.rig.snap();
          this.events.onFinish?.(this._results());
          audio.stopRace();
        }
      }
    } else if (this.phase === "finished") {
      this._updateWorldVisuals(dt, true);
      this.effects.update(dt);
    }

    this.rig.update(dt, this.player, { phase: this.phase, track: this.track });
    followSun(this.player.x, this.player.z);

    audio.update({
      speed: Math.hypot(this.player.vx, this.player.vz),
      topSpeed: this.phys.top,
      throttle: this.input.throttle ? 1 : 0,
      boost: this.player.boost,
      drift: this.player.drift,
    });

    this._hudAccum += dt;
    if (this._hudAccum > 0.07) {
      this._hudAccum = 0;
      this.events.onHud?.(this.getHud());
    }
  }

  _updateCountdown(dt) {
    this.countdown -= dt;
    const n = Math.max(0, Math.ceil(this.countdown));
    if (n !== this._countN) {
      this._countN = n;
      if (n > 0) {
        this.events.onCountdown?.(String(n));
        audio.beep(false);
        this.track.setStartLights(n === 3 ? 2 : n === 2 ? 4 : 5);
      } else {
        this.phase = "racing";
        this.events.onCountdown?.("GO");
        audio.beep(true);
        this.track.setStartLights(5, true);
        this.events.onMessage?.("GO!", "go");
        this.rig.snapNext = false;
      }
    }

    this._updateIdleCars(dt);
    if (this.phase === "countdown") {
      this.track.setStartLights(this._countN === 3 ? 2 : this._countN === 2 ? 4 : 5);
    }
  }

  _updateIdleCars(dt) {
    const p = this.player;
    p.car.update(dt, { speed: 0, steer: 0, boost: 0, drift: 0 });
    p.car.group.position.set(p.x, 0, p.z);
    p.car.group.rotation.y = p.yaw;
    p.car.setNight(this.track.theme.night ? 1 : 0);
    for (const r of this.rivals) {
      r.car.update(dt, { speed: 0, steer: 0, boost: 0, drift: 0 });
      r.car.group.position.set(r.x, 0, r.z);
      r.car.group.rotation.y = r.yaw;
      r.car.setNight(this.track.theme.night ? 1 : 0);
    }
  }

  _updatePlayerPhysics(dt) {
    const st = this.player;
    const phys = this.phys;
    const locked = this.phase === "finishing";
    const inp = this.input;
    const throttle = locked ? false : inp.throttle;
    const brake = locked ? true : inp.brake;
    const steer = locked ? 0 : inp.steer;
    const handbrake = locked ? false : inp.handbrake;
    const wantBoost = !locked && inp.nitro && st.nitro > 0.6;

    let fx = Math.sin(st.yaw);
    let fz = Math.cos(st.yaw);
    let rx = Math.cos(st.yaw);
    let rz = -Math.sin(st.yaw);
    let vx = st.vx;
    let vz = st.vz;
    let vf = vx * fx + vz * fz;
    let vl = vx * rx + vz * rz;
    const speed = Math.hypot(vx, vz);
    const offroadNow = !this.freeRoam && Math.abs(st.lateral) > this.track.half + 0.35;

    /* ---- steering ---- */
    const turningIn = Math.abs(steer) > Math.abs(st.steerAmount);
    st.steerAmount = damp(st.steerAmount, steer, turningIn ? 15 : 9, dt);

    const speedFactor = clamp(speed / 6.5, 0, 1);
    const speedNorm = clamp(speed / phys.top, 0, 1);
    let turnRate = phys.turn * (0.99 - 0.52 * speedNorm);
    if (handbrake) turnRate *= 1.5;
    if (st.drifting) turnRate *= 1.14;
    if (offroadNow) turnRate *= 0.88;
    // At hyper speed the same yaw rate would be a teleport; cap it by a
    // plausible lateral grip budget so 800 km/h stays drivable.
    turnRate = Math.min(turnRate, (phys.grip * 7.2 + 10) / Math.max(speed, 14));

    // a fresh handbrake tap gives the rear axle its kick
    const justHb = handbrake && !st.prevHandbrake;
    if (justHb && speed > 9 && Math.abs(st.steerAmount) > 0.1) st.driftKick = 1;
    st.prevHandbrake = handbrake;
    st.driftKick = Math.max(0, st.driftKick - dt * 2.0);

    const dirSign = vf >= -0.5 ? 1 : -1;
    const dYaw =
      st.steerAmount * turnRate * speedFactor * dt * dirSign * (1 + st.driftKick * 0.3);
    st.yaw += dYaw;

    // The velocity direction follows the heading, less so when the rear is loose.
    let follow = 0.94;
    if (handbrake) follow = 0.4;
    else if (st.drifting) follow = 0.58;
    if (offroadNow) follow = Math.min(follow, 0.6);
    const rot = dYaw * follow;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const nvx = vx * cos + vz * sin;
    const nvz = -vx * sin + vz * cos;
    vx = nvx;
    vz = nvz;

    fx = Math.sin(st.yaw);
    fz = Math.cos(st.yaw);
    rx = Math.cos(st.yaw);
    rz = -Math.sin(st.yaw);
    vf = vx * fx + vz * fz;
    vl = vx * rx + vz * rz;

    /* ---- slip + drift state ---- */
    const slip = Math.atan2(vl, Math.max(3.2, Math.abs(vf))) * (vf >= 0 ? 1 : -1);
    const slipAbs = Math.abs(slip);
    const speedNow = Math.hypot(vx, vz);
    const wantsDrift = handbrake && Math.abs(st.steerAmount) > 0.16 && speedNow > 9;
    if (!offroadNow && speedNow > 7 && (wantsDrift || slipAbs > 0.15)) {
      st.driftGrace = 0.45;
    } else {
      st.driftGrace = Math.max(0, st.driftGrace - dt);
    }
    const wasDrifting = st.drifting;
    st.drifting =
      !offroadNow && speedNow > 6.5 && st.driftGrace > 0 && (wantsDrift || slipAbs > 0.1);

    if (st.drifting) {
      st.driftHoldTime += dt;
      st.driftMultiplier = 1 + Math.min(4, Math.floor(st.driftHoldTime / 1.15));
      if (slipAbs > 0.1) {
        st.driftChain += slipAbs * speedNow * 7.5 * st.driftMultiplier * dt;
      }
    } else if (wasDrifting) {
      this._bankDrift(st);
    }

    /* ---- nitro ---- */
    st.boosting = wantBoost && st.nitro > 0;
    if (st.boosting) {
      st.nitro = Math.max(0, st.nitro - phys.nitroDrain * dt);
      if (st.nitro <= 0.05) st.boosting = false;
    } else {
      st.nitro = Math.min(100, st.nitro + (4.5 + st.drift * 16) * dt);
    }

    /* ---- engine / brakes ---- */
    const topLimit =
      phys.top *
        (st.boosting ? phys.nitroTop : 1) *
        (offroadNow ? 0.93 : 1) *
        (this.freeRoam ? 1.06 : 1) +
      (st.boosting ? 2 : 0);
    if (throttle) {
      const accel = phys.accel * (st.boosting ? phys.nitroAccel : 1) * (offroadNow ? 0.78 : 1);
      if (vf < topLimit) {
        const curve = phys.hyper ? 0.34 : 0.55;
        vf += accel * (1 - clamp(vf / topLimit, 0, 1) * curve) * dt;
      }
    } else {
      vf -= vf * 0.34 * dt;
    }
    if (brake) {
      if (vf > 0.4) vf -= phys.brake * dt;
      else vf = Math.max(-13, vf - phys.accel * 0.32 * dt);
    }
    if (handbrake && vf > 0) vf -= 4.5 * dt;
    vf -= vf * (offroadNow ? 0.24 : phys.hyper ? 0.028 : 0.075) * dt;

    /* ---- tyre grip ---- */
    let grip = phys.grip;
    if (handbrake) grip *= 0.13;
    else if (st.drifting) grip *= 0.16;
    if (offroadNow) grip *= 0.72;
    // Stop a huge slide from becoming an unrecoverable spin.
    if (slipAbs > 0.95) grip *= 1.9;
    vl *= Math.exp(-grip * dt);

    // self-aligning torque pulls the nose toward the direction of travel
    if (st.drifting && slipAbs > 0.12) {
      st.yaw += Math.sign(slip) * clamp(slipAbs - 0.1, 0, 0.7) * 0.6 * dt;
    }

    if (st.boosting) vf += 3.4 * dt;
    vf = clamp(vf, -14, Math.max(topLimit, 8));

    st.speed = Math.hypot(vf, vl);
    st.slip = slip;
    st.slipAbs = slipAbs;
    st.drift = damp(st.drift, clamp(slipAbs / 0.62, 0, 1), 8, dt);
    st.offroad = offroadNow;

    if (st.boosting && !this._wasBoosting) {
      audio.boost();
      this.rig.addTrauma(0.16);
      this.events.onMessage?.("NITRO", "nitro");
    }
    this._wasBoosting = st.boosting;

    st.vx = fx * vf + rx * vl;
    st.vz = fz * vf + rz * vl;
    st.x += st.vx * dt;
    st.z += st.vz * dt;

    if (this.freeRoam) {
      this._boundsYard();
      if (this.track.collidePlayer) this.track.collidePlayer(st);
      st.sample = this.track.start.sample;
      st.lateral = 0;
    } else {
      this._projectPlayer();
      this._boundsPlayer();
    }
    this._padsPlayer(dt);

    st.car.group.position.set(st.x, 0, st.z);
    st.car.group.rotation.y = st.yaw;
    st.car.setNight(this.track.theme.night ? 1 : 0);
    st.car.update(dt, {
      speed: st.speed,
      steer: st.steerAmount,
      brake: inp.brake || locked,
      boost: st.boosting ? 1 : st.boost,
      drift: st.drift,
      accel: throttle ? 1 : brake ? -1 : 0,
      topSpeed: phys.top,
    });
    if (st.car.consumePop && st.car.consumePop()) {
      audio.exhaustPop();
      this.rig.addTrauma(0.05);
    }
    st.accelVis = damp(st.accelVis, throttle ? 1 : -1, 4, dt);
    st.boost = damp(st.boost, st.boosting ? 1 : 0, 8, dt);
  }

  _bankDrift(st) {
    const score = Math.round(st.driftChain);
    if (score >= 40) {
      st.driftTotal += score;
      st.bestDrift = Math.max(st.bestDrift, score);
      const nitroGain = clamp(score / 12, 4, 46);
      st.nitro = Math.min(100, st.nitro + nitroGain);
      this.events.onMessage?.(`+${score.toLocaleString()} DRIFT  ×${st.driftMultiplier}`, "drift");
      this.events.onDriftBank?.(score, st.driftMultiplier);
      audio.pickup();
      this.rig.addTrauma(0.08);
    }
    st.driftChain = 0;
    st.driftHoldTime = 0;
    st.driftMultiplier = 1;
  }

  _boundsYard() {
    const st = this.player;
    const limit = this.track.barrierOff - 2;
    let hit = false;
    let nx = 0;
    let nz = 0;
    if (st.x > limit) {
      st.x = limit;
      if (st.vx > 0) { st.vx *= -0.32; st.vz *= 0.8; hit = true; nx = -1; }
    } else if (st.x < -limit) {
      st.x = -limit;
      if (st.vx < 0) { st.vx *= -0.32; st.vz *= 0.8; hit = true; nx = 1; }
    }
    if (st.z > limit) {
      st.z = limit;
      if (st.vz > 0) { st.vz *= -0.32; st.vx *= 0.8; hit = true; nz = -1; }
    } else if (st.z < -limit) {
      st.z = -limit;
      if (st.vz < 0) { st.vz *= -0.32; st.vx *= 0.8; hit = true; nz = 1; }
    }
    if (hit && this._wallCd <= 0) {
      this._wallCd = 0.4;
      this.rig.addTrauma(0.5);
      audio.crash(0.8);
      this.effects.impact(st.x + nx * 1.2, 0.6, st.z + nz * 1.2, nx, nz, 0.9);
    }
  }

  _projectPlayer() {
    const st = this.player;
    const track = this.track;
    const pts = track.samples;
    const N = track.N;
    let bestIdx = st.idx;
    let bestD = Infinity;
    for (let k = -34; k <= 34; k++) {
      const idx = mod(st.idx + k, N);
      const p = pts[idx];
      const dx = st.x - p.x;
      const dz = st.z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        bestIdx = idx;
      }
    }
    const p = pts[bestIdx];
    const t = track.tangents[bestIdx];
    const along = (st.x - p.x) * t.x + (st.z - p.z) * t.z;
    let s = bestIdx * track.segLen + along;
    s = mod(s, track.length);
    const smp = track.sampleAtDistance(s);
    st.distance += this._wrapDelta(s - st.prevS);
    st.prevS = s;
    st.sample = smp;
    st.idx = bestIdx;
    st.lateral = (st.x - smp.x) * smp.nx + (st.z - smp.z) * smp.nz;
    st.offroad = Math.abs(st.lateral) > track.half + 0.35;
    if (st.lateral > track.half) {
      st.offroad = true;
    }
  }

  _wrapDelta(d) {
    const L = this.track.length;
    if (d > L / 2) return d - L;
    if (d < -L / 2) return d + L;
    return d;
  }

  _boundsPlayer() {
    const st = this.player;
    const track = this.track;
    const limit = track.barrierOff - 1.15;
    if (Math.abs(st.lateral) <= limit) return;
    const sign = Math.sign(st.lateral);
    const smp = st.sample;
    const push = Math.abs(st.lateral) - limit;
    st.x -= smp.nx * push * sign;
    st.z -= smp.nz * push * sign;
    st.lateral = limit * sign;
    const vn = st.vx * smp.nx + st.vz * smp.nz;
    if (vn * sign > 0) {
      st.vx -= smp.nx * vn * 1.55;
      st.vz -= smp.nz * vn * 1.55;
      st.vx *= 0.8;
      st.vz *= 0.8;
      st.yaw -= sign * 0.1;
      if (this._wallCd <= 0) {
        this._wallCd = 0.32;
        this.rig.addTrauma(clamp(0.28 + Math.abs(vn) * 0.035, 0.25, 0.9));
        audio.crash(clamp(Math.abs(vn) / 22, 0.2, 1));
        this.effects.impact(
          st.x + smp.nx * sign * 1.2,
          0.5,
          st.z + smp.nz * sign * 1.2,
          -smp.nx * sign,
          -smp.nz * sign,
          0.7
        );
        st.car.update(0, { speed: 0, steer: 0, boost: 0, drift: 0 });
      }
    }
  }

  _padsPlayer(dt) {
    const st = this.player;
    for (const pad of this.track.pads) {
      if (pad.cooldown > 0) {
        pad.cooldown -= dt;
        continue;
      }
      const dx = st.x - pad.x;
      const dz = st.z - pad.z;
      if (dx * dx + dz * dz < 26) {
        pad.cooldown = 3;
        st.nitro = Math.min(100, st.nitro + 34);
        const fx = Math.sin(st.yaw);
        const fz = Math.cos(st.yaw);
        st.vx += fx * 5;
        st.vz += fz * 5;
        this.effects.padBurst(pad.x, pad.z, this.track.theme.accent2);
        audio.pickup();
        this.rig.addTrauma(0.12);
        this._padFlash = 1;
        this.events.onMessage?.("BOOST PAD", "nitro");
      }
    }
  }

  _updateRivals(dt) {
    const others = this.racers.map((r) => ({ distance: r.distance, lateral: r.lateral }));
    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      if (r.finished) {
        r.speed = damp(r.speed, 0, 1.2, dt);
        r.distance += r.speed * dt;
        r.car.update(dt, { speed: r.speed, steer: 0, boost: 0, drift: 0 });
        continue;
      }
      r.update(dt, {
        playerDistance: this.player.distance,
        others,
      });
      const steerVis = clamp(-r.yawRate * 0.24, -1, 1);
      r.car.update(dt, {
        speed: r.speed,
        steer: steerVis,
        brake: r.brakeVis > 0.5,
        boost: r.boosting ? 1 : 0,
        drift: r.drift,
      });
      r.car.group.position.set(r.x, 0, r.z);
      r.car.group.rotation.y = r.yaw;
      r.car.setNight(this.track.theme.night ? 1 : 0);
      if (!r.finished && r.distance >= this.track.length * this.laps) {
        r.finished = true;
        r.finishTime = this.time;
      }
    }
  }

  _checkCollisions() {
    const st = this.player;
    for (const r of this.rivals) {
      const dx = r.x - st.x;
      const dz = r.z - st.z;
      const d2 = dx * dx + dz * dz;
      const min = 3.0;
      if (d2 > min * min || d2 < 0.0001) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const nz = dz / d;
      const overlap = (min - d) * 0.5;
      st.x -= nx * overlap;
      st.z -= nz * overlap;
      r.lateral -= (nx * r.sample.nx + nz * r.sample.nz) * overlap * 0.7;
      r.lateral = clamp(r.lateral, -this.track.half, this.track.half);
      r.x -= nx * overlap * 0.6;
      r.z -= nz * overlap * 0.6;
      const relSpeed = Math.hypot(st.vx, st.vz) + r.speed;
      const ps = clamp(relSpeed / 60, 0.2, 1.4);
      st.vx -= nx * 2.5 * ps;
      st.vz -= nz * 2.5 * ps;
      r.speed *= 0.97;
      st.lateral = (st.x - st.sample.x) * st.sample.nx + (st.z - st.sample.z) * st.sample.nz;
      if (this._collideCd <= 0) {
        this._collideCd = 0.3;
        this.effects.impact(st.x + nx * 1.2, 0.55, st.z + nz * 1.2, nx, nz, 0.7);
        audio.crash(0.6 * ps);
        this.rig.addTrauma(0.3 * ps);
      }
    }
  }

  _updateLapLogic() {
    if (this.freeRoam) return;
    const st = this.player;
    const L = this.track.length;
    const done = Math.floor(Math.max(0, st.distance) / L);
    if (done > st.lapsDone) {
      st.lapsDone = Math.min(done, this.laps);
      if (st.lapsDone > 0 && st.lapsDone <= this.laps) {
        const lapTime = this.time - st.lapStart;
        st.lapStart = this.time;
        st.lastLap = lapTime;
        st.lapTimes.push(lapTime);
        if (st.bestLap == null || lapTime < st.bestLap) {
          st.bestLap = lapTime;
          this.events.onMessage?.(`BEST LAP ${fmtTime(lapTime)}`, "best");
        } else {
          this.events.onMessage?.(`LAP ${fmtTime(lapTime)}`, "lap");
        }
        if (st.lapsDone < this.laps) {
          audio.lap();
          if (st.lapsDone === this.laps - 1) {
            this.events.onMessage?.("FINAL LAP", "final");
          }
          this.events.onLap?.(st.lapsDone + 1, this.laps);
        }
      }
    }
  }

  _updateWorldVisuals(dt, frozen = false) {
    const st = this.player;
    if (frozen) {
      st.car.update(dt, { speed: 0, steer: 0, boost: 0, drift: 0 });
    }
    st.car.group.position.set(st.x, 0, st.z);
    st.car.group.rotation.y = st.yaw;
    for (const r of this.rivals) {
      if (r.finished) continue;
      r.car.group.position.set(r.x, 0, r.z);
      r.car.group.rotation.y = r.yaw;
    }
  }

  _updateEffects(dt) {
    const st = this.player;
    const fx = Math.sin(st.yaw);
    const fz = Math.cos(st.yaw);
    const rx = Math.cos(st.yaw);
    const rz = -Math.sin(st.yaw);
    const dims = st.car.dimensions;
    const rear = dims.length / 2;

    if (st.boosting) {
      for (const side of [-0.42, 0.42]) {
        const ex = st.x - fx * (rear + 0.1) + rx * side;
        const ez = st.z - fz * (rear + 0.1) + rz * side;
        this.effects.nitroTrail(ex, 0.4, ez, fx, fz, 0x8feaff, 1, st.vx, st.vz);
      }
    }
    if (st.drift > 0.2 && st.speed > 8 && !st.offroad) {
      const fogStrength = clamp(st.drift, 0, 1);
      for (const side of [-0.82, 0.82]) {
        this.effects.tireSmoke(
          st.x - fx * rear * 0.78 + rx * side,
          0.12,
          st.z - fz * rear * 0.78 + rz * side,
          fogStrength
        );
      }
      this.effects.driftFog(
        st.x - fx * rear * 0.6,
        0.18,
        st.z - fz * rear * 0.6,
        fogStrength
      );
      if (fogStrength > 0.45) {
        this.effects.driftFog(
          st.x - fx * rear * 0.85,
          0.14,
          st.z - fz * rear * 0.85,
          fogStrength * 0.8
        );
      }
    }
    const layingRubber =
      !st.offroad &&
      st.speed > 6 &&
      (st.drifting || st.drift > 0.3 || (this.input.handbrake && st.speed > 9));
    if (layingRubber) {
      st.skidAccum += st.speed * dt;
      if (st.skidAccum > 0.32) {
        st.skidAccum = 0;
        const width = 0.24 + st.drift * 0.06;
        for (const side of [-0.82, 0.82]) {
          const wx = st.x - fx * rear * 0.78 + rx * side;
          const wz = st.z - fz * rear * 0.78 + rz * side;
          this.effects.skid(wx, wz, st.yaw, width, side);
        }
      }
    } else {
      if (st.skidAccum > 0) this.effects.skidBreak();
      st.skidAccum = 0;
    }
    if (st.offroad && st.speed > 9) {
      if (Math.random() < 0.85) {
        const side = Math.random() < 0.5 ? -1 : 1;
        this.effects.tireSmoke(
          st.x - fx * rear * 0.9 + rx * side * 1.1,
          0.08,
          st.z - fz * rear * 0.9 + rz * side * 1.1,
          clamp(st.speed / 60, 0.3, 1),
          true
        );
      }
    }
    if (Math.random() < 0.06 && st.boosting) {
      this.effects.backfire(st.x - fx * rear, 0.36, st.z - fz * rear, fx, fz);
    }

    for (const r of this.rivals) {
      if (r.boosting && Math.random() < 0.5) {
        const f = Math.sin(r.yaw);
        const g = Math.cos(r.yaw);
        this.effects.nitroTrail(
          r.x - f * 2.3, 0.4, r.z - g * 2.3, f, g, r.spec.accent, 0.7,
          f * r.speed, g * r.speed
        );
      }
    }
    this._padFlash = Math.max(0, this._padFlash - dt * 2);
  }

  _checkFinish(dt) {
    if (this.freeRoam) return;
    const st = this.player;
    if (st.finished) return;
    const total = this.track.length * this.laps;
    if (st.distance >= total) {
      st.finished = true;
      st.finishTime = this.time;
      this.phase = "finishing";
      this.finishTimer = 1.9;
      this.events.onMessage?.("FINISH", "finish");
      audio.finish();
      this.rig.setMode(0);
    }
  }

  lapOf(r) {
    return Math.min(this.laps, Math.floor(Math.max(0, r.distance) / this.track.length) + 1);
  }

  _order() {
    const arr = this.racers.slice();
    arr.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.distance - a.distance;
    });
    return arr;
  }

  getHud() {
    const st = this.player;
    const roam = this.freeRoam;
    const order = this._order();
    const position = roam ? 1 : order.indexOf(st) + 1;
    const speed = Math.hypot(st.vx, st.vz);
    const gear = clamp(Math.floor(speed / (this.phys.top / 6)) + 1, 1, 6);
    const standings = roam
      ? []
      : order.map((r, i) => ({
          pos: i + 1,
          name: r.isPlayer ? "YOU" : r.name,
          isPlayer: !!r.isPlayer,
          lap: this.lapOf(r),
          distance: r.distance,
          finished: r.finished,
        }));
    const currentLap = this.lapOf(st);
    let lapTime = 0;
    if (this.phase === "racing" || this.phase === "finishing") {
      lapTime = this.time - st.lapStart;
    }
    const tangentDot =
      st.sample ? st.vx * st.sample.tx + st.vz * st.sample.tz : 1;
    return {
      phase: this.phase,
      time: this.time,
      lap: roam ? 0 : currentLap,
      laps: roam ? 0 : this.laps,
      position,
      total: roam ? 1 : this.racers.length,
      speed: speed * 3.6,
      speedRaw: speed,
      gear,
      nitro: st.nitro,
      boosting: st.boosting,
      drift: st.drift,
      drifting: !!st.drifting,
      driftScore: Math.round(st.driftChain),
      driftCombo: st.driftMultiplier,
      driftTotal: Math.round(st.driftTotal),
      driftBest: Math.round(st.bestDrift),
      driftAngle: Math.round((st.slipAbs || 0) * (180 / Math.PI)),
      slip: st.slip || 0,
      offroad: st.offroad,
      roam,
      wrongWay: !roam && tangentDot < -1.5 && speed > 4,
      lapTime: roam ? this.time : lapTime,
      lastLap: st.lastLap,
      bestLap: st.bestLap,
      standings,
      racers: this.racers.map((r) => ({
        x: r.x,
        z: r.z,
        progress: r.distance,
        isPlayer: !!r.isPlayer,
      })),
      player: { x: st.x, z: st.z, progress: st.distance },
      def: this.def,
      mode: this.mode,
      carSpec: this.carSpec,
    };
  }

  _results() {
    const order = this._order();
    const winner = order[0];
    const st = this.player;
    const rows = order.map((r, i) => {
      let gap = null;
      if (i > 0) {
        if (r.finished && winner.finished) gap = r.finishTime - winner.finishTime;
        else if (!r.finished && st.finished) {
          const distGap = st.distance - r.distance;
          gap = distGap / Math.max(18, r.speed || 25);
        }
      }
      return {
        pos: i + 1,
        name: r.isPlayer ? "YOU" : r.name,
        car: r.spec.name,
        isPlayer: !!r.isPlayer,
        time: r.finished ? r.finishTime : null,
        gap,
        finished: r.finished,
        lap: this.lapOf(r),
      };
    });
    return {
      position: order.indexOf(st) + 1,
      total: this.racers.length,
      time: st.finished ? st.finishTime : null,
      bestLap: st.bestLap,
      lapTimes: st.lapTimes.slice(),
      rows,
      carSpec: this.carSpec,
      def: this.def,
      mode: this.mode,
    };
  }

  dispose() {
    audio.stopRace();
    for (const r of this.rivals) r.car?.dispose();
    this.player.car?.dispose();
    disposeTrack(this.track);
    if (this.group.parent) this.group.parent.remove(this.group);
  }
}
