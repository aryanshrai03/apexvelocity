import * as THREE from "three";
import { glowTexture, smokeTexture, debrisTexture } from "./textures.js";
import { makeCanvas, clamp, TAU } from "./util.js";

/* --------------------------------------------------------------------------
   Point-sprite particle pool. One draw call per system; simulation lives in
   JS and streams into typed arrays each frame.
   -------------------------------------------------------------------------- */

const VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;
  uniform float uScale;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uScale / max(0.2, -mv.z), 1.0, 320.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 t = texture2D(uMap, gl_PointCoord);
    float a = t.a * vAlpha;
    if (a < 0.008) discard;
    gl_FragColor = vec4(vColor * t.rgb, a);
  }
`;

let sharedUniformScale = { value: 500 };

window.addEventListener("resize", () => {
  sharedUniformScale.value = window.innerHeight * 0.5 * Math.min(window.devicePixelRatio || 1, 2);
});
sharedUniformScale.value = window.innerHeight * 0.5 * Math.min(window.devicePixelRatio || 1, 2);

export class ParticleSystem {
  constructor(scene, { max = 500, texture, additive = true, depthWrite = false, opacity = 1 } = {}) {
    this.max = max;
    this.count = 0;
    this.parts = [];
    for (let i = 0; i < max; i++) {
      this.parts.push({
        alive: false, life: 0, maxLife: 1,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        drag: 0, gravity: 0,
        size0: 1, size1: 1,
        alpha0: 1, alpha1: 0,
        r: 1, g: 1, b: 1,
        curl: 0, phase: 0,
      });
    }
    this._cursor = 0;

    this.positions = new Float32Array(max * 3);
    this.sizes = new Float32Array(max);
    this.alphas = new Float32Array(max);
    this.colors = new Float32Array(max * 3);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(this.alphas, 1));
    geo.setAttribute("aColor", new THREE.BufferAttribute(this.colors, 3));
    geo.setDrawRange(0, 0);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100000);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: texture || glowTexture() },
        uScale: sharedUniformScale,
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite,
      depthTest: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: false,
    });
    this.geometry = geo;
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 4 : 3;
    this.opacity = opacity;
    scene.add(this.points);
  }

  spawn(o) {
    // find a free slot from the cursor; particles visually overlapping is fine
    let p = null;
    const n = this.parts.length;
    for (let i = 0; i < n; i++) {
      const idx = (this._cursor + i) % n;
      if (!this.parts[idx].alive) {
        p = this.parts[idx];
        this._cursor = (idx + 1) % n;
        break;
      }
    }
    if (!p) {
      p = this.parts[this._cursor];
      this._cursor = (this._cursor + 1) % n;
    }
    p.alive = true;
    p.life = p.maxLife = o.life ?? 0.8;
    p.x = o.x ?? 0;
    p.y = o.y ?? 0;
    p.z = o.z ?? 0;
    p.vx = o.vx ?? 0;
    p.vy = o.vy ?? 0;
    p.vz = o.vz ?? 0;
    p.drag = o.drag ?? 1.6;
    p.gravity = o.gravity ?? 0;
    p.size0 = o.size0 ?? o.size ?? 0.5;
    p.size1 = o.size1 ?? p.size0;
    p.alpha0 = o.alpha0 ?? this.opacity;
    p.alpha1 = o.alpha1 ?? 0;
    p.r = o.r ?? 1;
    p.g = o.g ?? 1;
    p.b = o.b ?? 1;
    p.curl = o.curl ?? 0;
    p.phase = Math.random() * TAU;
    return p;
  }

  update(dt) {
    const parts = this.parts;
    let write = 0;
    const pos = this.positions;
    const sizes = this.sizes;
    const alphas = this.alphas;
    const cols = this.colors;

    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag + p.gravity * dt;
      if (p.curl) {
        p.phase += p.curl * dt;
        p.x += Math.cos(p.phase) * p.curl * 0.04 * dt;
        p.z += Math.sin(p.phase) * p.curl * 0.04 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const size = p.size0 + (p.size1 - p.size0) * t;
      const alpha = (p.alpha0 + (p.alpha1 - p.alpha0) * t) * (t > 0.82 ? (1 - t) / 0.18 : 1);
      pos[write * 3] = p.x;
      pos[write * 3 + 1] = p.y;
      pos[write * 3 + 2] = p.z;
      sizes[write] = size;
      alphas[write] = alpha;
      cols[write * 3] = p.r;
      cols[write * 3 + 1] = p.g;
      cols[write * 3 + 2] = p.b;
      write++;
    }

    this.count = write;
    this.geometry.setDrawRange(0, write);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
  }

  dispose() {
    this.points.parent?.remove(this.points);
    this.geometry.dispose();
    this.material.dispose();
  }
}

/* --------------------------------------------------------------------------
   Combined effects rig
   -------------------------------------------------------------------------- */

function ringTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext("2d");
  g.clearRect(0, 0, S, S);
  const grad = g.createRadialGradient(S / 2, S / 2, S * 0.18, S / 2, S / 2, S * 0.48);
  grad.addColorStop(0, "rgba(255,255,255,0)");
  grad.addColorStop(0.72, "rgba(255,255,255,.15)");
  grad.addColorStop(0.9, "rgba(255,255,255,.9)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const _c = new THREE.Color();

/* --------------------------------------------------------------------------
   Persistent tyre marks. Continuous ribbon strips in one dynamic mesh:
   no gaps, no blocky tiles, no per-frame allocation.
   -------------------------------------------------------------------------- */

class SkidMarks {
  constructor(scene, max = 6000) {
    this.max = max;
    this.cursor = 0;
    this.filled = 0;
    this.last = new Map();
    this.positions = new Float32Array(max * 6 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      "position",
      new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage)
    );
    geo.setDrawRange(0, 0);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100000);
    this.material = new THREE.MeshBasicMaterial({
      color: 0x0c0c0d,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this.geometry = geo;
  }

  breakTrail() {
    this.last.clear();
  }

  add(x, z, yaw, width = 0.26, key = 0) {
    const half = width * 0.5;
    const ex = Math.cos(yaw) * half;
    const ez = -Math.sin(yaw) * half;
    const prev = this.last.get(key);
    if (!prev) {
      this.last.set(key, { x, z, ex, ez });
      return;
    }
    const dx = x - prev.x;
    const dz = z - prev.z;
    if (dx * dx + dz * dz < 0.03) return;

    const p = this.positions;
    const o = this.cursor * 18;
    const px1 = prev.x + prev.ex, pz1 = prev.z + prev.ez;
    const px2 = prev.x - prev.ex, pz2 = prev.z - prev.ez;
    const cx1 = x + ex, cz1 = z + ez;
    const cx2 = x - ex, cz2 = z - ez;
    const Y = 0.026;
    // two triangles: p1,p2,c2 and p1,c2,c1
    p[o] = px1; p[o + 1] = Y; p[o + 2] = pz1;
    p[o + 3] = px2; p[o + 4] = Y; p[o + 5] = pz2;
    p[o + 6] = cx2; p[o + 7] = Y; p[o + 8] = cz2;
    p[o + 9] = px1; p[o + 10] = Y; p[o + 11] = pz1;
    p[o + 12] = cx2; p[o + 13] = Y; p[o + 14] = cz2;
    p[o + 15] = cx1; p[o + 16] = Y; p[o + 17] = cz1;

    this.cursor = (this.cursor + 1) % this.max;
    if (this.filled < this.max) this.filled++;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.setDrawRange(0, this.filled * 6);
    this.last.set(key, { x, z, ex, ez });
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
  }
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.flames = new ParticleSystem(scene, {
      max: 620,
      texture: glowTexture(),
      additive: true,
    });
    this.smoke = new ParticleSystem(scene, {
      max: 760,
      texture: smokeTexture(),
      additive: false,
    });
    this.sparks = new ParticleSystem(scene, {
      max: 320,
      texture: debrisTexture(),
      additive: true,
    });
    this.rings = new ParticleSystem(scene, {
      max: 40,
      texture: ringTexture(),
      additive: true,
    });
    this.skids = new SkidMarks(scene);
  }

  update(dt) {
    this.flames.update(dt);
    this.smoke.update(dt);
    this.sparks.update(dt);
    this.rings.update(dt);
  }

  skid(x, z, yaw, width = 0.26, key = 0) {
    this.skids.add(x, z, yaw, width, key);
  }

  skidBreak() {
    this.skids.breakTrail();
  }

  driftFog(x, y, z, strength = 1) {
    _c.setHex(0xe4e8ee);
    this.smoke.spawn({
      x: x + (Math.random() - 0.5) * 0.9,
      y: y + Math.random() * 0.3,
      z: z + (Math.random() - 0.5) * 0.9,
      vx: (Math.random() - 0.5) * 1.4,
      vy: 0.4 + Math.random() * 1.0,
      vz: (Math.random() - 0.5) * 1.4,
      life: 1.1 + Math.random() * 0.9,
      size0: 1.1,
      size1: 4.6 + Math.random() * 1.8,
      alpha0: 0.32 * strength,
      r: _c.r, g: _c.g, b: _c.b,
      drag: 0.75,
      curl: 2.4,
    });
  }

  nitroTrail(x, y, z, dirX, dirZ, color = 0x7de8ff, intensity = 1, carVx = 0, carVz = 0) {
    _c.setHex(color);
    // Particles keep almost all of the car's velocity, so the plume hugs the
    // exhaust instead of being left behind as a dotted line.
    const keep = 0.965;
    for (let i = 0; i < 3; i++) {
      this.flames.spawn({
        x: x + (Math.random() - 0.5) * 0.12,
        y: y + (Math.random() - 0.5) * 0.1,
        z: z + (Math.random() - 0.5) * 0.14,
        vx: carVx * keep - dirX * (2.2 + Math.random() * 2.4) + (Math.random() - 0.5) * 0.7,
        vy: 0.15 + Math.random() * 0.55,
        vz: carVz * keep - dirZ * (2.2 + Math.random() * 2.4) + (Math.random() - 0.5) * 0.7,
        life: 0.13 + Math.random() * 0.16,
        size0: (0.13 + Math.random() * 0.12) * intensity,
        size1: (0.34 + Math.random() * 0.28) * intensity,
        alpha0: 0.5 * intensity,
        r: Math.min(1.6, _c.r * 1.9),
        g: Math.min(1.6, _c.g * 1.9),
        b: Math.min(1.6, _c.b * 1.9),
        drag: 3.2,
      });
    }
    if (Math.random() < 0.5) {
      _c.setHex(0xffffff);
      this.flames.spawn({
        x, y, z,
        vx: carVx * 0.985 - dirX * 4 + (Math.random() - 0.5) * 0.8,
        vy: 0.12 + Math.random() * 0.4,
        vz: carVz * 0.985 - dirZ * 4 + (Math.random() - 0.5) * 0.8,
        life: 0.1,
        size0: 0.2,
        size1: 0.06,
        alpha0: 0.9,
        r: 1.6, g: 1.7, b: 1.8,
        drag: 3.4,
      });
    }
  }

  tireSmoke(x, y, z, strength = 1, dust = false) {
    const n = strength > 0.7 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      if (dust) {
        _c.setHex(0xb9a17d);
        this.smoke.spawn({
          x: x + (Math.random() - 0.5) * 0.5,
          y: 0.12,
          z: z + (Math.random() - 0.5) * 0.5,
          vx: (Math.random() - 0.5) * 2.4,
          vy: 0.8 + Math.random() * 1.6,
          vz: (Math.random() - 0.5) * 2.4,
          life: 0.7 + Math.random() * 0.7,
          size0: 0.5,
          size1: 2.4,
          alpha0: 0.34 * strength,
          r: _c.r, g: _c.g, b: _c.b,
          drag: 1.2,
          curl: 1.2,
        });
      } else {
        _c.setHex(0xd8dce4);
        this.smoke.spawn({
          x: x + (Math.random() - 0.5) * 0.46,
          y: y + Math.random() * 0.2,
          z: z + (Math.random() - 0.5) * 0.46,
          vx: (Math.random() - 0.5) * 1.8,
          vy: 0.7 + Math.random() * 1.4,
          vz: (Math.random() - 0.5) * 1.8,
          life: 0.65 + Math.random() * 0.65,
          size0: 0.4,
          size1: 2.3 * (0.7 + strength * 0.5),
          alpha0: 0.34 * strength,
          r: _c.r, g: _c.g, b: _c.b,
          drag: 1.1,
          curl: 1.5,
        });
      }
    }
  }

  impact(x, y, z, dirX, dirZ, power = 1) {
    for (let i = 0; i < 14 * power; i++) {
      const a = Math.random() * TAU;
      const sp = 4 + Math.random() * 12 * power;
      this.sparks.spawn({
        x, y, z,
        vx: Math.cos(a) * sp + dirX * 3,
        vy: 1 + Math.random() * 6,
        vz: Math.sin(a) * sp + dirZ * 3,
        life: 0.28 + Math.random() * 0.4,
        size0: 0.12 + Math.random() * 0.14,
        size1: 0.02,
        alpha0: 1,
        gravity: -14,
        drag: 0.6,
        r: 1.8, g: 0.9 + Math.random() * 0.5, b: 0.2,
      });
    }
    this.wave(x, y, z, 0xffb36b, 0.22 + power * 0.15);
  }

  padBurst(x, z, color = 0x6cf7ff) {
    _c.setHex(color);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * TAU;
      const sp = 4 + Math.random() * 11;
      this.flames.spawn({
        x, y: 0.2 + Math.random() * 0.4, z,
        vx: Math.cos(a) * sp,
        vy: 2 + Math.random() * 5,
        vz: Math.sin(a) * sp,
        life: 0.3 + Math.random() * 0.4,
        size0: 0.24 + Math.random() * 0.2,
        size1: 0.02,
        alpha0: 1,
        drag: 2,
        r: _c.r * 1.6, g: _c.g * 1.6, b: _c.b * 1.6,
      });
    }
    this.wave(x, 0.2, z, color, 0.4);
  }

  backfire(x, y, z, dirX, dirZ) {
    for (let i = 0; i < 5; i++) {
      this.flames.spawn({
        x, y, z,
        vx: -dirX * (3 + Math.random() * 3) + (Math.random() - 0.5),
        vy: 0.2 + Math.random(),
        vz: -dirZ * (3 + Math.random() * 3) + (Math.random() - 0.5),
        life: 0.16 + Math.random() * 0.12,
        size0: 0.3,
        size1: 0.06,
        alpha0: 0.9,
        drag: 2,
        r: 1.8, g: 0.8, b: 0.25,
      });
    }
  }

  wave(x, y, z, color = 0xffffff, life = 0.4) {
    _c.setHex(color);
    this.rings.spawn({
      x, y, z,
      vx: 0, vy: 0.5, vz: 0,
      life,
      size0: 1.4,
      size1: 7,
      alpha0: 0.9,
      alpha1: 0,
      drag: 2,
      r: Math.min(1.5, _c.r * 1.4),
      g: Math.min(1.5, _c.g * 1.4),
      b: Math.min(1.5, _c.b * 1.4),
    });
  }

  dispose() {
    this.flames.dispose();
    this.smoke.dispose();
    this.sparks.dispose();
    this.rings.dispose();
    this.skids.dispose();
  }
}
