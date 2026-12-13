import * as THREE from "three";
import { carPhysics } from "./data.js";
import { clamp, damp, lerp, mod, TAU } from "./util.js";

/* --------------------------------------------------------------------------
   Rival AI: follows the spline by arc length, brakes for curvature ahead,
   picks a racing line, avoids traffic and fires nitro on straights.
   -------------------------------------------------------------------------- */

export class Rival {
  constructor({ name, spec, track, lane, gridGap, level }) {
    this.name = name;
    this.spec = spec;
    this.track = track;
    this.lane = lane;
    this.level = level;
    const phys = carPhysics(spec);
    this.phys = phys;

    this.startGap = gridGap;
    this.distance = -gridGap;
    this.speed = 0;
    this.yaw = 0;
    this.yawRate = 0;

    this.lateral = lane;
    this.targetLateral = lane;
    this.baseLane = lane;
    this.lookaheadCurv = 0;
    this.boosting = false;
    this.boostTimer = 0;
    this.boostCooldown = 2 + Math.random() * 4;
    this.nitro = 100;

    this.skill = clamp(
      0.72 +
        (level.pace - 0.85) * 1.2 +
        (Math.random() - 0.5) * 0.16,
      0.45,
      1.15
    );
    this.pace = level.pace;
    this.rubber = level.rubber;
    this.aggro = level.aggro;
    this.wobble = Math.random() * TAU;

    this.x = 0;
    this.z = 0;
    this.prevX = 0;
    this.prevZ = 0;
    this.sample = null;
    this.drift = 0;
    this.accelVis = 0;

    this._place();
    this.prevX = this.x;
    this.prevZ = this.z;
  }

  _place() {
    const s = this.track.sampleAtDistance(this.distance);
    const x = s.x + s.nx * this.lateral;
    const z = s.z + s.nz * this.lateral;
    this.x = x;
    this.z = z;
    this.sample = s;
    this.yaw = Math.atan2(s.tx, s.tz);
  }

  reset() {
    this.distance = -this.startGap;
    this.speed = 0;
    this.lateral = this.baseLane;
    this.targetLateral = this.baseLane;
    this.nitro = 100;
    this.boosting = false;
    this.boostTimer = 0;
    this.boostCooldown = 1.5 + Math.random() * 3;
    this._place();
    this.prevX = this.x;
    this.prevZ = this.z;
    this.yawRate = 0;
    this.drift = 0;
  }

  update(dt, ctx) {
    const { track } = this;
    const topSpeed = this.phys.top;
    const s = track.sampleAtDistance(this.distance);
    this.sample = s;

    /* --- curvature lookahead --- */
    const lookBack = 10 + this.speed * 0.5;
    const curvNow = track.sampleAtDistance(this.distance + lookBack).curvature;
    this.lookaheadCurv = curvNow;

    const latAcc = 16 + this.spec.stats.grp * 1.85;
    const brake = this.phys.brake;
    let target = topSpeed * this.pace * (0.94 + this.skill * 0.08);

    for (const ahead of [16, 38, 66, 100]) {
      const c = track.sampleAtDistance(this.distance + ahead).curvature;
      const corner = Math.sqrt(latAcc / Math.max(Math.abs(c), 0.00035));
      const allowed = Math.sqrt(corner * corner + 2 * brake * Math.max(0, ahead - 7));
      target = Math.min(target, allowed);
    }
    target = Math.max(target, 15);

    /* --- rubber banding keeps the pack honest --- */
    if (ctx.playerDistance != null) {
      const delta = ctx.playerDistance - this.distance;
      const rb = clamp(delta / 260, -1, 1);
      target *= 1 + rb * this.rubber * 1.6;
    }

    /* --- nitro on straights --- */
    if (this.boostTimer > 0) {
      this.boostTimer -= dt;
      this.boosting = this.boostTimer > 0;
      if (!this.boosting) this.boostCooldown = 3 + Math.random() * 5;
    } else {
      this.boosting = false;
      this.boostCooldown -= dt;
      if (
        this.boostCooldown <= 0 &&
        this.nitro > 32 &&
        Math.abs(curvNow) < 0.0055 &&
        this.speed > 18
      ) {
        this.boosting = true;
        this.boostTimer = 1.1 + Math.random() * 1.1;
        this.nitro -= 25;
      }
    }
    if (this.boosting) {
      target *= 1.1;
      this.nitro = Math.max(0, this.nitro - 18 * dt);
    } else {
      this.nitro = Math.min(100, this.nitro + 5 * dt);
    }

    /* --- longitudinal integration --- */
    this.brakeVis = damp(this.brakeVis || 0, this.speed > target + 0.5 ? 1 : 0, 7, dt);
    const accel = this.phys.accel * (this.boosting ? 1.35 : 1);
    if (this.speed < target) {
      this.speed = Math.min(target, this.speed + accel * dt);
      this.accelVis = damp(this.accelVis, 1, 4, dt);
    } else {
      const over = this.speed - target;
      const braking = Math.min(brake, over * 2.2 + 6);
      this.speed = Math.max(target, this.speed - braking * dt);
      this.accelVis = damp(this.accelVis, -0.6, 4, dt);
    }
    this.speed = clamp(this.speed, 0, this.phys.top * 1.25);
    this.distance += this.speed * dt;

    /* --- racing line + traffic --- */
    const inside = clamp(curvNow * 220, -1, 1);
    let laneTarget = this.baseLane + inside * (track.half * 0.5);

    const others = ctx.others || [];
    for (const o of others) {
      if (o === this) continue;
      const gap = o.distance - this.distance;
      if (gap > 0 && gap < 26 && Math.abs(o.lateral) < track.half) {
        const lateralGap = o.lateral - this.lateral;
        if (Math.abs(lateralGap) < 3.4) {
          const side = lateralGap >= 0 ? -1 : 1;
          laneTarget = o.lateral + side * (3.4 + (26 - gap) * 0.06);
          if (gap < 10) this.speed *= 1 - dt * 1.2;
        }
      }
    }
    laneTarget = clamp(laneTarget, -track.half * 0.78, track.half * 0.78);
    this.targetLateral = laneTarget;
    this.lateral = damp(this.lateral, laneTarget, 1.5 + this.skill * 0.8, dt);

    this.wobble += dt * 0.6;
    const wobble = Math.sin(this.wobble) * Math.min(0.4, this.speed * 0.006);
    this.lateral = clamp(this.lateral + wobble * dt, -track.half, track.half);

    /* --- place on track --- */
    const s2 = track.sampleAtDistance(this.distance);
    const x = s2.x + s2.nx * this.lateral;
    const z = s2.z + s2.nz * this.lateral;
    this.prevX = this.x;
    this.prevZ = this.z;
    this.x = x;
    this.z = z;

    const dx = this.x - this.prevX;
    const dz = this.z - this.prevZ;
    if (dx * dx + dz * dz > 0.00001) {
      const desiredYaw = Math.atan2(dx, dz);
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= TAU;
      while (diff < -Math.PI) diff += TAU;
      const turnRate = 7;
      this.yaw += clamp(diff, -turnRate * dt, turnRate * dt);
      this.yawRate = damp(this.yawRate, diff / Math.max(dt, 0.001), 6, dt);
    }

    this.drift = damp(
      this.drift,
      clamp(Math.abs(this.yawRate) * this.speed * 0.004, 0, 1),
      5,
      dt
    );
  }

  get progressLap() {
    return Math.floor(Math.max(0, this.distance) / this.track.length) + 1;
  }
}

export function buildRivals({ track, playerSpec, names, level, count = 5 }) {
  const rivals = [];
  const pool = (ctx) =>
    ctx.sort(() => Math.random() - 0.5);
  // choose a mix of different chassis, never the player's
  const specPool = [];
  const all = names.specs;
  for (let i = 0; i < count; i++) {
    const choices = all.filter((c) => c.id !== playerSpec.id);
    specPool.push(choices[i % choices.length]);
  }
  pool(specPool);

  const gaps = [12, 19.5, 27, 34.5, 42];
  const lanes = [-3.7, 3.7, -3.7, 3.7, -3.7];
  for (let i = 0; i < count; i++) {
    rivals.push(
      new Rival({
        name: names.drivers[i % names.drivers.length],
        spec: specPool[i],
        track,
        lane: lanes[i % lanes.length],
        gridGap: gaps[i],
        level,
      })
    );
  }
  return rivals;
}
