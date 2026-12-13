import * as THREE from "three";
import { clamp, damp, lerp, TAU } from "./util.js";

const _desired = new THREE.Vector3();
const _look = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 0; // 0 chase, 1 far, 2 hood
    this.modes = ["CHASE", "FAR", "HOOD"];
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.trauma = 0;
    this.time = 0;
    this.fov = camera.fov;
    this.roll = 0;
    this.snapNext = true;
    this.shakePower = 1;
  }

  setMode(i) {
    this.mode = ((i % 3) + 3) % 3;
    return this.modes[this.mode];
  }

  nextMode() {
    return this.setMode(this.mode + 1);
  }

  addTrauma(v) {
    this.trauma = clamp(this.trauma + v, 0, 1);
  }

  snap() {
    this.snapNext = true;
  }

  update(dt, state, opts = {}) {
    this.time += dt;
    const camera = this.camera;
    const speed = Math.abs(state.speed || 0);
    const boost = clamp(state.boost || 0, 0, 1);
    const phase = opts.phase || "racing";
    const track = opts.track;

    _fwd.set(Math.sin(state.yaw), 0, Math.cos(state.yaw));
    const velDir = _dir.set(state.vx || 0, 0, state.vz || 0);
    const vlen = velDir.length();
    if (vlen > 1.5) velDir.multiplyScalar(1 / vlen);
    else velDir.copy(_fwd);

    let desiredFov = 60;

    if (phase === "countdown") {
      const a = this.time * 0.32 + 0.7;
      const radius = 8.6;
      _desired.set(
        state.x + Math.cos(a) * radius,
        2.6 + Math.sin(this.time * 0.5) * 0.35,
        state.z + Math.sin(a) * radius
      );
      _look.set(state.x, 0.75, state.z);
      desiredFov = 46;
      this.snapNext = this.snapNext || true;
    } else if (phase === "finished") {
      const a = this.time * 0.22;
      const radius = 12;
      _desired.set(state.x + Math.cos(a) * radius, 4.2, state.z + Math.sin(a) * radius);
      _look.set(state.x, 0.75, state.z);
      desiredFov = 48;
    } else if (this.mode === 2) {
      // hood
      _desired
        .set(state.x, 0.92, state.z)
        .addScaledVector(_fwd, 0.65)
        .addScaledVector(_up, 0.5);
      _look
        .set(state.x, 0.9, state.z)
        .addScaledVector(velDir, 22);
      desiredFov = 66 + clamp(speed / 90, 0, 1) * 8 + boost * 6;
    } else {
      const far = this.mode === 1;
      const blend = clamp((speed - 2) / 45, 0, 1);
      const dir = _dir.copy(_fwd).lerp(velDir, blend * 0.4).normalize();
      const back = (far ? 11.6 : 6.9) + clamp(speed, 0, 170) * (far ? 0.05 : 0.028);
      const height = (far ? 4.1 : 2.65) + clamp(speed / 100, 0, 1) * (far ? 0.8 : 0.4);
      _desired
        .set(state.x, height, state.z)
        .addScaledVector(dir, -back);
      _look
        .set(state.x, 1.0, state.z)
        .addScaledVector(dir, 7 + speed * 0.13)
        .addScaledVector(_up, 0.08);
      desiredFov = (far ? 55 : 61) + clamp(speed / 170, 0, 1) * 9 + boost * 8;
    }

    if (this.snapNext) {
      this.pos.copy(_desired);
      this.look.copy(_look);
      this.snapNext = false;
    } else {
      const posRate = phase === "racing" ? 9.5 + clamp(speed, 0, 110) * 0.12 : 3.2;
      this.pos.x = damp(this.pos.x, _desired.x, posRate, dt);
      this.pos.y = damp(this.pos.y, _desired.y, posRate * 1.2, dt);
      this.pos.z = damp(this.pos.z, _desired.z, posRate, dt);
      const lookRate = phase === "racing" ? 10 + clamp(speed, 0, 110) * 0.06 : 4;
      this.look.x = damp(this.look.x, _look.x, lookRate, dt);
      this.look.y = damp(this.look.y, _look.y, lookRate, dt);
      this.look.z = damp(this.look.z, _look.z, lookRate, dt);
    }

    // trauma shake
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const shake = this.trauma * this.trauma * this.shakePower;
    const t = this.time * 43;
    const ox = Math.sin(t * 1.7) * 0.34 * shake;
    const oy = Math.cos(t * 2.3) * 0.26 * shake;
    const oz = Math.sin(t * 2.9) * 0.24 * shake;

    camera.position.set(this.pos.x + ox, this.pos.y + oy, this.pos.z + oz);
    const steer = clamp(state.steer ?? state.steerAmount ?? 0, -1, 1);
    const roll = damp(this.roll, clamp(-steer * 0.016, -0.03, 0.03), 4, dt);
    camera.up.set(roll, 1, 0).normalize();
    camera.lookAt(this.look.x + ox * 0.4, this.look.y + oy * 0.4, this.look.z + oz * 0.4);

    this.fov = damp(this.fov, desiredFov, 3.5, dt);
    if (Math.abs(camera.fov - this.fov) > 0.01) {
      camera.fov = this.fov;
      camera.updateProjectionMatrix();
    }
  }
}

/* Simple orbit used by the garage screens. */
export class OrbitRig {
  constructor(camera) {
    this.camera = camera;
    this.angle = 0.6;
    this.target = new THREE.Vector3(0, 0.85, 0);
    this.radius = 7.4;
    this.height = 2.1;
    this.autoSpeed = 0.1;
    this.manual = 0;
    this.dragging = false;
  }

  reset() {
    this.angle = 0.6;
  }

  update(dt, opts = {}) {
    const auto = opts.auto !== false;
    if (auto && !this.dragging) this.angle += this.autoSpeed * dt + this.manual * dt;
    this.manual *= Math.exp(-4 * dt);
    const radius = opts.radius ?? this.radius;
    const height = opts.height ?? this.height;
    const x = Math.sin(this.angle) * radius;
    const z = Math.cos(this.angle) * radius;
    const targetY = opts.targetY ?? 0.85;
    this.camera.position.x = x;
    this.camera.position.y = height + Math.sin(this.angle * 2) * 0.18;
    this.camera.position.z = z;
    this.camera.up.set(0, 1, 0);
    // Offset the aim point sideways so the car can sit off-centre on screen.
    const shift = opts.screenShift || 0;
    let tx = 0;
    let tz = 0;
    if (shift) {
      const fx = -x / radius;
      const fz = -z / radius;
      // camera-right = forward x up
      const rx = -fz;
      const rz = fx;
      tx = -rx * shift;
      tz = -rz * shift;
    }
    this.camera.lookAt(tx, targetY, tz);
    if (this.camera.fov !== 42) {
      this.camera.fov = 42;
      this.camera.updateProjectionMatrix();
    }
  }
}
