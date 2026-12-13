import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TAU, clamp, lerp, mulberry32, damp } from "./util.js";
import { getTheme } from "./data.js";
import { groundTexture, windowsTexture, glowTexture, chevronTexture } from "./textures.js";
import { buildCar } from "./car.js";
import { audio } from "./audio.js";

/* ==========================================================================
   DOWNTOWN — a living free-roam city: signalised grid, varied towers and
   storefronts, streetlights, NPC traffic that obeys the lights, and
   pedestrians who can be launched into the stratosphere.
   ========================================================================== */

const SP = 84;            // street pitch
const GRID = 5;           // streets at k*SP for k in [-5, 5]
const EXTENT = GRID * SP; // 420
const ROAD_HALF = 8;
const LANE = 4.0;
const BLOCK = SP - ROAD_HALF * 2; // 68
const BARRIER = 437;

const NEON = [0xff3f95, 0x38edff, 0xffb03a, 0x7dff5a, 0xb45aff, 0xff5a2b, 0x4ce3ff, 0xffe14c];
const PED_COLORS = [0xd95f4b, 0x4b7dd9, 0xe8c34a, 0x5fbf77, 0xd8d8e0, 0x8a5fd9, 0x3fc1c9, 0xe07ba8, 0xf2f2f2, 0x2e6fd9];

function cloneTex(tex, rx = 1, ry = 1) {
  const t = tex.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = tex.colorSpace;
  t.needsUpdate = true;
  t.userData.perTrack = true;
  return t;
}

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4();
const _c = new THREE.Color();

/* Axis-aligned (optionally Y-rotated / X-tilted) box pushed into a merge list. */
function pushBox(list, x, y, z, w, h, d, ry = 0, rx = 0, color = null, uvScale = null, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _v.set(x, y, z);
  _m.compose(_v, _q, _s.set(1, 1, 1));
  g.applyMatrix4(_m);
  if (uvScale) {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uvScale[0], uv.getY(i) * uvScale[1]);
  }
  if (color !== null) {
    _c.setHex(color);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  }
  list.push(g);
  return g;
}

function pushCyl(list, x, y, z, rTop, rBot, h, color = null, seg = 10) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
  g.translate(x, y + h / 2, z);
  if (color !== null) {
    _c.setHex(color);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  }
  list.push(g);
  return g;
}

function angleLerp(a, b, t) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
}

function angleDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

/* Traffic light phase: 17s cycle. Returns {ns, ew} each 'G' | 'Y' | 'R'. */
function signalPhase(time) {
  const t = time % 17;
  if (t < 7) return { ns: "G", ew: "R" };
  if (t < 8.5) return { ns: "Y", ew: "R" };
  if (t < 15.5) return { ns: "R", ew: "G" };
  return { ns: "R", ew: "Y" };
}

const NPC_SPECS = [
  { style: "gt", paint: 0xaab3c5, paint2: 0x14161c },
  { style: "compact", paint: 0xc8543c, paint2: 0x14161c },
  { style: "ev", paint: 0x4a86d9, paint2: 0x10131a },
  { style: "muscle", paint: 0xd9b23a, paint2: 0x181206 },
  { style: "gt", paint: 0x5f9e77, paint2: 0x0e1410 },
  { style: "compact", paint: 0xe2ddd2, paint2: 0x1a1c20 },
  { style: "ev", paint: 0x8a5fd9, paint2: 0x120a24 },
  { style: "muscle", paint: 0xb84a56, paint2: 0x180a0c },
];

/* --------------------------------------------------------------------------
   Pedestrian geometry — merged boxes with vertex colours; instance colour
   multiplies the (white) torso/arms.
   -------------------------------------------------------------------------- */
function pedestrianGeometry() {
  const parts = [];
  const add = (w, h, d, x, y, z, color) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    _c.setHex(color);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(g);
  };
  add(0.15, 0.78, 0.17, -0.11, 0.39, 0, 0x23262e); // legs
  add(0.15, 0.78, 0.17, 0.11, 0.39, 0, 0x2b2f38);
  add(0.44, 0.62, 0.25, 0, 1.09, 0, 0xffffff);       // torso
  add(0.12, 0.58, 0.14, -0.30, 1.06, 0, 0xffffff);   // arms
  add(0.12, 0.58, 0.14, 0.30, 1.06, 0, 0xffffff);
  add(0.27, 0.30, 0.27, 0, 1.56, 0, 0xe8c39a);       // head
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

function treeGeometry() {
  const parts = [];
  const add = (geo, color) => {
    _c.setHex(color);
    const n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(geo);
  };
  const trunk = new THREE.CylinderGeometry(0.14, 0.22, 2.6, 7);
  trunk.translate(0, 1.3, 0);
  add(trunk, 0x3a2d22);
  const c1 = new THREE.SphereGeometry(1.7, 10, 8);
  c1.scale(1, 1.25, 1);
  c1.translate(0, 3.9, 0);
  add(c1, 0x1e4028);
  const c2 = new THREE.SphereGeometry(1.15, 9, 7);
  c2.translate(0.9, 3.1, 0.4);
  add(c2, 0x275434);
  const c3 = new THREE.SphereGeometry(1.0, 9, 7);
  c3.translate(-0.8, 3.3, -0.5);
  add(c3, 0x18351f);
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/* --------------------------------------------------------------------------
   buildCity
   -------------------------------------------------------------------------- */
export function buildCity(def) {
  const theme = getTheme(def);
  const group = new THREE.Group();
  group.name = "downtown";
  const rng = mulberry32(20240);

  const collidersBox = [];    // {minX,maxX,minZ,maxZ}
  const collidersCircle = []; // {x,z,r}

  /* ================= ground ================= */
  const roadTex = cloneTex(groundTexture("asphalt"), 110, 110);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(EXTENT * 2 + ROAD_HALF * 2 + 24, EXTENT * 2 + ROAD_HALF * 2 + 24),
    new THREE.MeshStandardMaterial({ map: roadTex, color: 0x8f939e, roughness: 0.96, metalness: 0.02, envMapIntensity: 0.25 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  const outerTex = cloneTex(groundTexture("concrete"), 700, 700);
  const outer = new THREE.Mesh(
    new THREE.CircleGeometry(5200, 64),
    new THREE.MeshStandardMaterial({ map: outerTex, color: 0x23242e, roughness: 1 })
  );
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.08;
  outer.receiveShadow = true;
  group.add(outer);

  /* ================= buildings ================= */
  const wallLists = [[], [], []];
  const roofParts = [];
  const concreteParts = [];
  const signParts = [];
  const propParts = [];

  const parks = new Set(["1,-1", "-2,2", "3,3", "-4,-3", "2,-4"]);

  function addBuilding(cx, cz, w, d, h, variant, tintRoof = true) {
    const uv = [(w + d) / 2 / 19, h / 54];
    pushBox(wallLists[variant], cx, h / 2, cz, w, h, d, 0, 0, null, uv);
    if (tintRoof) pushBox(roofParts, cx, h + 0.18, cz, w + 0.5, 0.36, d + 0.5, 0, 0, 0x14161d);
    collidersBox.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 });
    // rooftop dressing
    const r = rng();
    if (r < 0.42) {
      pushBox(propParts, cx + (rng() - 0.5) * w * 0.4, h + 0.9, cz + (rng() - 0.5) * d * 0.4, 3.4, 1.5, 2.6, rng() * 0.6, 0, 0x2c3038);
    } else if (r < 0.58 && w > 20 && d > 20) {
      const tx = cx + (rng() - 0.5) * w * 0.3;
      const tz = cz + (rng() - 0.5) * d * 0.3;
      pushCyl(propParts, tx, h + 0.3, tz, 1.7, 1.9, 3.6, 0x3a2c22, 10);
      const cone = new THREE.ConeGeometry(2.1, 1.6, 10);
      cone.translate(tx, h + 0.3 + 3.6 + 0.8, tz);
      _c.setHex(0x1d1f26);
      const n = cone.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
      cone.setAttribute("color", new THREE.BufferAttribute(col, 3));
      propParts.push(cone);
    }
  }

  function addSpire(cx, cz, baseY, hgt) {
    const cone = new THREE.ConeGeometry(3.2, hgt, 4);
    cone.rotateY(Math.PI / 4);
    cone.translate(cx, baseY + hgt / 2, cz);
    _c.setHex(0x22242e);
    const n = cone.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    cone.setAttribute("color", new THREE.BufferAttribute(col, 3));
    propParts.push(cone);
    pushBox(signParts, cx, baseY + hgt * 0.55, cz, 0.5, 0.5, 0.5, 0, 0, 0xff3f95);
  }

  let tallestCenter = null; // {x,z,h} for the signature spire

  for (let bi = -GRID; bi < GRID; bi++) {
    for (let bj = -GRID; bj < GRID; bj++) {
      const cx = (bi + 0.5) * SP;
      const cz = (bj + 0.5) * SP;
      const distC = Math.hypot(cx, cz);
      const s = clamp(1.28 - distC / 480, 0.42, 1.28);
      if (parks.has(`${bi},${bj}`)) continue;

      const variant = Math.floor(rng() * 3);
      const roll = rng();

      if (roll < 0.3) {
        /* single tower (+ annex) */
        const w = 28 + rng() * 12;
        const d = 28 + rng() * 12;
        const h = Math.max(20, (52 + rng() * 48) * s);
        addBuilding(cx, cz, w, d, h, variant);
        if (rng() < 0.55) {
          const aw = 13 + rng() * 5;
          const aoff = Math.min(w / 2 + 7, 30.5 - aw / 2);
          addBuilding(cx + aoff * (rng() < 0.5 ? -1 : 1), cz + (rng() - 0.5) * 14, aw, 16, h * (0.35 + rng() * 0.2), (variant + 1) % 3);
        }
        if (distC < 130 && (!tallestCenter || h > tallestCenter.h)) tallestCenter = { x: cx, z: cz, h };
      } else if (roll < 0.62) {
        /* midrise quad */
        const off = 16.5;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const w = 22 + rng() * 5;
            const d = 22 + rng() * 5;
            const h = Math.max(11, (16 + rng() * 17) * s);
            addBuilding(cx + sx * off, cz + sz * off, w, d, h, Math.floor(rng() * 3));
          }
        }
      } else if (roll < 0.86) {
        /* storefront perimeter + interior tower */
        const hd = 12.5;
        const edges = rng() < 0.5 ? 4 : 3;
        const sides = [];
        if (edges === 4) sides.push("N", "S", "E", "W");
        else {
          const pool = ["N", "S", "E", "W"].sort(() => rng() - 0.5);
          sides.push(pool[0], pool[1], pool[2]);
        }
        for (const side of sides) {
          let bx = cx, bz = cz, bw = BLOCK - 14, bd = hd, ry = 0;
          const eoff = 30.5 - hd / 2;
          if (side === "N") bz = cz - eoff;
          if (side === "S") bz = cz + eoff;
          if (side === "E") { bx = cx + eoff; bw = hd; bd = BLOCK - 14; }
          if (side === "W") { bx = cx - eoff; bw = hd; bd = BLOCK - 14; }
          const hh = 7 + rng() * 4.5;
          addBuilding(bx, bz, bw, bd, hh, variant, false);
          pushBox(roofParts, bx, hh + 0.16, bz, bw + 0.4, 0.32, bd + 0.4, ry, 0, 0x181a21);
          /* neon sign band facing the street */
          const signLen = (side === "N" || side === "S" ? bw : bd) * (0.55 + rng() * 0.3);
          const nc = NEON[Math.floor(rng() * NEON.length)];
          const out = side === "N" ? -1 : side === "S" ? 1 : 0;
          const outX = side === "W" ? -1 : side === "E" ? 1 : 0;
          if (side === "N" || side === "S") {
            pushBox(signParts, bx, 4.6, bz + out * (bd / 2 + 0.18), signLen, 1.15, 0.3, 0, 0, nc);
            pushBox(concreteParts, bx, 3.4, bz + out * (bd / 2 + 1.1), bw * 0.9, 0.12, 2.3, 0, out * 0.28, 0x333845);
          } else {
            pushBox(signParts, bx + outX * (bw / 2 + 0.18), 4.6, bz, 0.3, 1.15, signLen, 0, 0, nc);
            pushBox(concreteParts, bx + outX * (bw / 2 + 1.1), 3.4, bz, 2.3, 0.12, bd * 0.9, 0, 0, 0x333845, null, -outX * 0.28);
          }
        }
        const ih = Math.max(16, (30 + rng() * 26) * s);
        addBuilding(cx, cz, 22 + rng() * 6, 22 + rng() * 6, ih, (variant + 2) % 3);
        if (rng() < 0.4) addSpire(cx, cz, ih + 0.3, 7 + rng() * 5);
      } else {
        /* podium + setback tower */
        const ph = 9 + rng() * 4;
        pushBox(wallLists[variant], cx, ph / 2, cz, 54, ph, 54, 0, 0, null, [54 / 19, ph / 54]);
        pushBox(roofParts, cx, ph + 0.16, cz, 54.4, 0.32, 54.4, 0, 0, 0x12141b);
        collidersBox.push({ minX: cx - 27, maxX: cx + 27, minZ: cz - 27, maxZ: cz + 27 });
        const th = Math.max(22, (34 + rng() * 34) * s);
        addBuilding(cx, cz, 24 + rng() * 6, 24 + rng() * 6, ph + th, (variant + 1) % 3);
        if (distC < 130 && (!tallestCenter || ph + th > tallestCenter.h)) tallestCenter = { x: cx, z: cz, h: ph + th };
      }
    }
  }

  if (tallestCenter) addSpire(tallestCenter.x, tallestCenter.z, tallestCenter.h + 0.3, 16);

  /* distant skyline silhouettes */
  for (let i = 0; i < 52; i++) {
    const a = (i / 52) * TAU + rng() * 0.1;
    const r = 660 + rng() * 340;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const w = 55 + rng() * 90;
    const h = 60 + rng() * 150;
    pushBox(wallLists[Math.floor(rng() * 3)], x, h / 2, z, w, h, w * (0.6 + rng() * 0.5), rng() * TAU, 0, null, [w / 19, h / 54]);
  }

  /* merge + add static building meshes */
  const wallMats = [0, 1, 2].map((v) => {
    const tex = cloneTex(windowsTexture(v));
    return new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: 0.6,
      color: 0x767d8c,
      roughness: 0.9,
      metalness: 0.08,
      envMapIntensity: 0.35,
    });
  });
  wallLists.forEach((list, i) => {
    if (!list.length) return;
    const merged = mergeGeometries(list, false);
    const mesh = new THREE.Mesh(merged, wallMats[i]);
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    for (const g of list) g.dispose();
    merged.userData = {};
  });

  const roofMesh = new THREE.Mesh(
    mergeGeometries(roofParts, false),
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95 })
  );
  roofMesh.matrixAutoUpdate = false;
  group.add(roofMesh);
  for (const g of roofParts) g.dispose();

  const concreteMesh = new THREE.Mesh(
    mergeGeometries(concreteParts, false),
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.92 })
  );
  concreteMesh.matrixAutoUpdate = false;
  group.add(concreteMesh);
  for (const g of concreteParts) g.dispose();

  const signMesh = new THREE.Mesh(
    mergeGeometries(signParts, false),
    new THREE.MeshBasicMaterial({ color: 0xbfbfbf, vertexColors: true })
  );
  signMesh.matrixAutoUpdate = false;
  group.add(signMesh);
  for (const g of signParts) g.dispose();

  const propMesh = new THREE.Mesh(
    mergeGeometries(propParts, false),
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9 })
  );
  propMesh.matrixAutoUpdate = false;
  group.add(propMesh);
  for (const g of propParts) g.dispose();

  /* ================= sidewalks ================= */
  const walkParts = [];
  for (let bi = -GRID; bi < GRID; bi++) {
    for (let bj = -GRID; bj < GRID; bj++) {
      const cx = (bi + 0.5) * SP;
      const cz = (bj + 0.5) * SP;
      pushBox(walkParts, cx, 0.07, cz, BLOCK + 1.2, 0.14, BLOCK + 1.2, 0, 0, null, [BLOCK / 8, BLOCK / 8]);
    }
  }
  const walkTex = cloneTex(groundTexture("concrete"), 1, 1);
  const walkMesh = new THREE.Mesh(
    mergeGeometries(walkParts, false),
    new THREE.MeshStandardMaterial({ map: walkTex, color: 0x5a5e68, roughness: 0.98 })
  );
  walkMesh.receiveShadow = true;
  walkMesh.matrixAutoUpdate = false;
  group.add(walkMesh);
  for (const g of walkParts) g.dispose();

  /* ================= road markings ================= */
  const markParts = [];
  const addMark = (x, z, w, l, ry, color) => pushBox(markParts, x, 0.02, z, w, 0.001, l, ry, 0, color);
  const nearIntersection = (v) => {
    const m = ((v % SP) + SP) % SP;
    return m < 12 || m > SP - 12;
  };
  for (let k = -GRID; k <= GRID; k++) {
    const c = k * SP;
    for (let p = -EXTENT - 4; p < EXTENT + 4; p += 7) {
      if (!nearIntersection(p)) addMark(p, c, 3.2, 0.4, 0, 0xd8b13a);
      if (!nearIntersection(p)) addMark(c, p, 0.4, 3.2, 0, 0xd8b13a);
    }
    for (let p = -EXTENT; p < EXTENT; p += 10.5) {
      addMark(p, c - 7.5, 10.2, 0.3, 0, 0xb9bec8);
      addMark(p, c + 7.5, 10.2, 0.3, 0, 0xb9bec8);
      addMark(c - 7.5, p, 0.3, 10.2, 0, 0xb9bec8);
      addMark(c + 7.5, p, 0.3, 10.2, 0, 0xb9bec8);
    }
  }
  /* crosswalks + stop lines at core intersections */
  for (let ki = -3; ki <= 3; ki++) {
    for (let kj = -3; kj <= 3; kj++) {
      const ix = ki * SP, iz = kj * SP;
      for (let s = -1; s <= 1; s += 2) {
        for (let i = -2; i <= 2; i++) {
          addMark(ix + i * 3.1, iz + s * 10.2, 1.7, 3.4, 0, 0xd6d9e0);
          addMark(ix + s * 10.2, iz + i * 3.1, 3.4, 1.7, 0, 0xd6d9e0);
        }
        addMark(ix - 4, iz + s * 13, 7.2, 0.55, 0, 0xe8ebf0);
        addMark(ix + s * 13, iz - 4, 0.55, 7.2, 0, 0xe8ebf0);
      }
    }
  }
  const markMesh = new THREE.Mesh(
    mergeGeometries(markParts, false),
    new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true })
  );
  markMesh.matrixAutoUpdate = false;
  markMesh.renderOrder = 1;
  group.add(markMesh);
  for (const g of markParts) g.dispose();

  /* ================= streetlamps ================= */
  {
    const poleGeo = (() => {
      const parts = [];
      const post = new THREE.CylinderGeometry(0.09, 0.13, 6.4, 7);
      post.translate(0, 3.2, 0);
      parts.push(post);
      const arm = new THREE.BoxGeometry(0.12, 0.12, 2.4);
      arm.translate(0, 6.25, 1.1);
      parts.push(arm);
      const head = new THREE.BoxGeometry(0.34, 0.16, 0.9);
      head.translate(0, 6.18, 2.1);
      parts.push(head);
      const merged = mergeGeometries(parts, false);
      for (const p of parts) p.dispose();
      return merged;
    })();
    const lampSpots = [];
    for (let k = -GRID; k <= GRID; k++) {
      const c = k * SP;
      let side = 1;
      for (let p = -EXTENT + 10; p <= EXTENT - 10; p += 42) {
        if (Math.abs(((p % SP) + SP) % SP) < 13 || p % SP > SP - 13) { side *= -1; continue; }
        lampSpots.push({ x: p, z: c + side * (ROAD_HALF + 0.7), ry: side > 0 ? Math.PI : 0 });
        lampSpots.push({ x: c + side * (ROAD_HALF + 0.7), z: p, ry: side > 0 ? -Math.PI / 2 : Math.PI / 2 });
        side *= -1;
      }
    }
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x22242c, roughness: 0.7, metalness: 0.5 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampSpots.length);
    const glowGeo = new THREE.SphereGeometry(0.17, 8, 6);
    const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.55, 0.85), toneMapped: false });
    const glows = new THREE.InstancedMesh(glowGeo, glowMat, lampSpots.length);
    const poolGeo = new THREE.CircleGeometry(5.2, 20);
    poolGeo.rotateX(-Math.PI / 2);
    const poolMat = new THREE.MeshBasicMaterial({
      map: glowTexture(), color: 0xffbe78, transparent: true, opacity: 0.06,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const pools = new THREE.InstancedMesh(poolGeo, poolMat, lampSpots.length);
    lampSpots.forEach((s, i) => {
      _e.set(0, s.ry, 0);
      _q.setFromEuler(_e);
      _m.compose(_v.set(s.x, 0, s.z), _q, _s.set(1, 1, 1));
      poles.setMatrixAt(i, _m);
      const hx = s.x - Math.sin(s.ry) * 2.1 * -1;
      const hz = s.z + Math.cos(s.ry) * 2.1;
      _m.compose(_v.set(hx, 6.1, hz), _q.identity(), _s.set(1, 1, 1));
      glows.setMatrixAt(i, _m);
      _m.compose(_v.set(hx, 0.05, hz), _q, _s.set(1, 1, 1));
      pools.setMatrixAt(i, _m);
      collidersCircle.push({ x: s.x, z: s.z, r: 0.32 });
    });
    poles.matrixAutoUpdate = false;
    glows.matrixAutoUpdate = false;
    pools.matrixAutoUpdate = false;
    pools.renderOrder = 2;
    group.add(poles, glows, pools);
  }

  /* ================= trees ================= */
  {
    const spots = [];
    for (let bi = -GRID; bi < GRID; bi++) {
      for (let bj = -GRID; bj < GRID; bj++) {
        const cx = (bi + 0.5) * SP;
        const cz = (bj + 0.5) * SP;
        const park = parks.has(`${bi},${bj}`);
        if (park) {
          for (let i = -1; i <= 1; i++) {
            for (let j = -1; j <= 1; j++) {
              if (rng() < 0.25) continue;
              spots.push({ x: cx + i * 20 + (rng() - 0.5) * 6, z: cz + j * 20 + (rng() - 0.5) * 6 });
            }
          }
        } else {
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              if (rng() < 0.45) spots.push({ x: cx + sx * (BLOCK / 2 - 3), z: cz + sz * (BLOCK / 2 - 3) });
            }
          }
          if (rng() < 0.5) spots.push({ x: cx + (rng() - 0.5) * 40, z: cz + (BLOCK / 2 - 3) * (rng() < 0.5 ? -1 : 1) });
        }
      }
    }
    const geo = treeGeometry();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95 });
    const trees = new THREE.InstancedMesh(geo, mat, spots.length);
    spots.forEach((s, i) => {
      const sc = 0.8 + rng() * 0.55;
      _e.set(0, rng() * TAU, 0);
      _q.setFromEuler(_e);
      _m.compose(_v.set(s.x, 0.14, s.z), _q, _s.set(sc, sc, sc));
      trees.setMatrixAt(i, _m);
      collidersCircle.push({ x: s.x, z: s.z, r: 0.5 * sc });
    });
    trees.matrixAutoUpdate = false;
    group.add(trees);
  }

  /* ================= traffic signals ================= */
  const signalHeads = { ns: [], ew: [] }; // indices into lamp instanced meshes
  let lampRed, lampYel, lampGrn, signalCount = 0;
  {
    const heads = [];
    for (let ki = -3; ki <= 3; ki++) {
      for (let kj = -3; kj <= 3; kj++) {
        const ix = ki * SP, iz = kj * SP;
        const approaches = [
          { d: [0, -1], axis: "ns" },
          { d: [0, 1], axis: "ns" },
          { d: [-1, 0], axis: "ew" },
          { d: [1, 0], axis: "ew" },
        ];
        for (const a of approaches) {
          const [dx, dz] = a.d;
          const rx = dz, rz = -dx; // right(d) in xz
          const x = ix + dx * 11.5 + rx * (ROAD_HALF + 1.6);
          const z = iz + dz * 11.5 + rz * (ROAD_HALF + 1.6);
          heads.push({ x, z, dx, dz, axis: a.axis });
        }
      }
    }
    signalCount = heads.length;
    const poleGeoS = new THREE.CylinderGeometry(0.09, 0.12, 5.6, 7);
    poleGeoS.translate(0, 2.8, 0);
    const poleMatS = new THREE.MeshStandardMaterial({ color: 0x1c1e24, roughness: 0.65, metalness: 0.5 });
    const polesS = new THREE.InstancedMesh(poleGeoS, poleMatS, signalCount);
    const headGeo = new THREE.BoxGeometry(0.85, 2.5, 0.45);
    const headMat = new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.6, metalness: 0.3 });
    const headsMesh = new THREE.InstancedMesh(headGeo, headMat, signalCount);
    const lampGeo = new THREE.SphereGeometry(0.17, 10, 8);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    lampRed = new THREE.InstancedMesh(lampGeo, lampMat, signalCount);
    lampYel = new THREE.InstancedMesh(lampGeo, lampMat.clone(), signalCount);
    lampGrn = new THREE.InstancedMesh(lampGeo, lampMat.clone(), signalCount);
    heads.forEach((h, i) => {
      const yaw = Math.atan2(-h.dx, -h.dz);
      _e.set(0, yaw, 0);
      _q.setFromEuler(_e);
      _m.compose(_v.set(h.x, 0, h.z), _q, _s.set(1, 1, 1));
      polesS.setMatrixAt(i, _m);
      _m.compose(_v.set(h.x, 5.5, h.z), _q, _s.set(1, 1, 1));
      headsMesh.setMatrixAt(i, _m);
      const fx = -h.dx, fz = -h.dz;
      const offs = [[lampRed, 0.72], [lampYel, 0], [lampGrn, -0.72]];
      for (const [mesh, oy] of offs) {
        _m.compose(_v.set(h.x + fx * 0.3, 5.5 + oy, h.z + fz * 0.3), _q.identity(), _s.set(1, 1, 1));
        mesh.setMatrixAt(i, _m);
      }
      if (h.axis === "ns") signalHeads.ns.push(i);
      else signalHeads.ew.push(i);
      collidersCircle.push({ x: h.x, z: h.z, r: 0.3 });
    });
    for (const m of [polesS, headsMesh, lampRed, lampYel, lampGrn]) {
      m.matrixAutoUpdate = false;
      m.instanceMatrix.needsUpdate = true;
      group.add(m);
    }
  }

  const LIT = {
    red: new THREE.Color(2.6, 0.22, 0.16),
    yel: new THREE.Color(2.6, 1.6, 0.25),
    grn: new THREE.Color(0.25, 2.4, 0.85),
  };
  const DIM = {
    red: new THREE.Color(0.3, 0.045, 0.045),
    yel: new THREE.Color(0.28, 0.18, 0.03),
    grn: new THREE.Color(0.03, 0.26, 0.1),
  };
  let lastPhaseKey = "";
  function applySignalPhase(ph) {
    const key = ph.ns + ph.ew;
    if (key === lastPhaseKey) return;
    lastPhaseKey = key;
    const setAxis = (idxs, st) => {
      for (const i of idxs) {
        lampRed.setColorAt(i, st === "R" ? LIT.red : DIM.red);
        lampYel.setColorAt(i, st === "Y" ? LIT.yel : DIM.yel);
        lampGrn.setColorAt(i, st === "G" ? LIT.grn : DIM.grn);
      }
    };
    setAxis(signalHeads.ns, ph.ns);
    setAxis(signalHeads.ew, ph.ew);
    for (const m of [lampRed, lampYel, lampGrn]) {
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
  applySignalPhase(signalPhase(0));

  /* ================= boost pads ================= */
  const pads = [];
  const padMats = [];
  {
    const padTex = chevronTexture(theme.accent2 || "#38edff");
    const spots = [
      { x: 0, z: 210, ry: Math.PI }, { x: 0, z: -210, ry: 0 },
      { x: 210, z: 0, ry: Math.PI / 2 }, { x: -210, z: 0, ry: -Math.PI / 2 },
      { x: 210, z: 210, ry: Math.PI / 4 }, { x: -210, z: -210, ry: Math.PI / 4 + Math.PI },
    ];
    for (const s of spots) {
      const pm = new THREE.MeshBasicMaterial({
        map: padTex, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(7, 12), pm);
      pad.rotation.order = "YXZ";
      pad.rotation.y = s.ry;
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(s.x, 0.05, s.z);
      pad.renderOrder = 3;
      group.add(pad);
      padMats.push(pm);
      pads.push({ x: s.x, z: s.z, cooldown: 0, mesh: pad });
    }
  }

  /* ================= NPC traffic ================= */
  const rightOf = (dx, dz) => [dz, -dx];
  const streetCoord = (idx) => idx * SP;
  const clampIdx = (i) => clamp(i, -GRID, GRID);

  function lanePoint(axis, streetIdx, dir, along) {
    // point on the (right-hand) lane of street `streetIdx`, `along` measured on the driving axis
    if (axis === "x") return { x: along, z: streetCoord(streetIdx) - dir * LANE };
    return { x: streetCoord(streetIdx) + dir * LANE, z: along };
  }

  function nextIntersection(axis, streetIdx, dir, pos) {
    const coord = axis === "x" ? pos.x : pos.z;
    let idx = Math.round(coord / SP);
    if (dir > 0) idx = Math.max(idx, Math.floor(coord / SP));
    else idx = Math.min(idx, Math.ceil(coord / SP));
    // find first intersection strictly ahead
    let cand = dir > 0 ? Math.floor(coord / SP) + 1 : Math.ceil(coord / SP) - 1;
    if (Math.abs(cand * SP - coord) < 2) cand += dir;
    cand = clampIdx(cand);
    if (axis === "x") return { x: cand * SP, z: streetCoord(streetIdx), idx: cand };
    return { x: streetCoord(streetIdx), z: cand * SP, idx: cand };
  }

  function exitsAt(axis, streetIdx, dir, inter) {
    const opts = [];
    const tryAdd = (a, sIdx, d) => {
      // must remain inside the grid
      if (sIdx < -GRID || sIdx > GRID) return;
      const interAxisCoord = a === "x" ? inter.x : inter.z;
      const nextCoord = interAxisCoord + d * SP;
      if (nextCoord < -EXTENT - 1 || nextCoord > EXTENT + 1) return;
      opts.push({ axis: a, streetIdx: sIdx, dir: d });
    };
    tryAdd(axis, streetIdx, dir); // straight
    if (axis === "x") {
      tryAdd("z", Math.round(inter.x / SP), -1);
      tryAdd("z", Math.round(inter.x / SP), 1);
    } else {
      tryAdd("x", Math.round(inter.z / SP), -1);
      tryAdd("x", Math.round(inter.z / SP), 1);
    }
    return opts;
  }

  function exitPoint(exit, inter) {
    const dx = exit.axis === "x" ? exit.dir : 0;
    const dz = exit.axis === "z" ? exit.dir : 0;
    const [rx, rz] = rightOf(dx, dz);
    return {
      x: inter.x + dx * 40 + rx * LANE,
      z: inter.z + dz * 40 + rz * LANE,
    };
  }

  const npcs = [];
  let player = null;
  let race = null;

  function spawnNpc(npc, nearPlayer) {
    const p = player || { x: 0, z: 380 };
    let best = null;
    for (let tries = 0; tries < 24; tries++) {
      const ki = Math.round((rng() * 2 - 1) * GRID);
      const kj = Math.round((rng() * 2 - 1) * GRID);
      const ix = ki * SP, iz = kj * SP;
      const d = Math.hypot(ix - p.x, iz - p.z);
      const want = nearPlayer ? [120, 300] : [230, 420];
      if (d >= want[0] && d <= want[1]) { best = { ix, iz, ki, kj }; break; }
      if (!best || d > 200) best = { ix, iz, ki, kj };
    }
    const axis = rng() < 0.5 ? "x" : "z";
    const streetIdx = axis === "x" ? best.kj : best.ki;
    const dir = rng() < 0.5 ? -1 : 1;
    const dx = axis === "x" ? dir : 0;
    const dz = axis === "z" ? dir : 0;
    const [rx, rz] = rightOf(dx, dz);
    const inter = axis === "x" ? { x: best.ix, z: streetCoord(streetIdx) } : { x: streetCoord(streetIdx), z: best.iz };
    npc.axis = axis;
    npc.streetIdx = streetIdx;
    npc.dir = dir;
    npc.x = inter.x - dx * 34 + rx * LANE;
    npc.z = inter.z - dz * 34 + rz * LANE;
    npc.yaw = Math.atan2(dx, dz);
    npc.speed = 0;
    npc.knock = 0;
    npc.spin = 0;
    npc.vx = 0;
    npc.vz = 0;
    npc.phase = "approach";
    npc.inter = inter;
    npc.exit = null;
    npc.target = { x: inter.x + rx * LANE, z: inter.z + rz * LANE };
    if (npc.car) {
      npc.car.group.position.set(npc.x, 0, npc.z);
      npc.car.group.rotation.y = npc.yaw;
    }
  }

  {
    const NPCCOUNT = 16;
    for (let i = 0; i < NPCCOUNT; i++) {
      const base = NPC_SPECS[i % NPC_SPECS.length];
      const spec = {
        id: "npc" + i,
        name: "TRAFFIC",
        style: base.style,
        paint: base.paint,
        paint2: base.paint2,
        accent: 0x8a93a5,
        rim: 0x6a707c,
        stripe: "none",
        number: "00",
        pops: false,
      };
      const car = buildCar(spec, { detail: false });
      car.group.visible = true;
      if (car.setNight) car.setNight(1);
      group.add(car.group);
      const npc = {
        car, x: 0, z: 0, yaw: 0, speed: 0,
        axis: "x", streetIdx: 0, dir: 1, inter: null, exit: null,
        target: { x: 0, z: 0 }, phase: "approach",
        cruise: 10.5 + rng() * 4.5,
        knock: 0, spin: 0, vx: 0, vz: 0,
      };
      npcs.push(npc);
    }
  }

  function updateNpc(npc, dt, ph) {
    const car = npc.car;
    if (npc.knock > 0) {
      npc.knock -= dt;
      npc.spin *= Math.exp(-2.2 * dt);
      npc.yaw += npc.spin * dt;
      npc.x += npc.vx * dt;
      npc.z += npc.vz * dt;
      npc.vx *= Math.exp(-3 * dt);
      npc.vz *= Math.exp(-3 * dt);
      npc.speed = Math.hypot(npc.vx, npc.vz);
      car.group.position.set(npc.x, 0, npc.z);
      car.group.rotation.y = npc.yaw;
      car.update(dt, { speed: npc.speed, steer: 0, brake: true, boost: 0, drift: 0 });
      if (player && Math.hypot(npc.x - player.x, npc.z - player.z) > 300) spawnNpc(npc, false);
      return;
    }

    const dx = npc.target.x - npc.x;
    const dz = npc.target.z - npc.z;
    const distT = Math.hypot(dx, dz);
    const desiredYaw = Math.atan2(dx, dz);
    const yawErr = angleDiff(npc.yaw, desiredYaw);
    const maxTurn = lerp(1.7, 0.55, clamp(npc.speed / 16, 0, 1));
    npc.yaw += clamp(yawErr, -maxTurn * dt, maxTurn * dt);

    let desired = npc.cruise;
    const turnSlow = clamp(Math.abs(yawErr) / 0.9, 0, 1);
    desired *= 1 - turnSlow * 0.55;

    /* traffic light */
    if (npc.inter) {
      const idist = Math.hypot(npc.inter.x - npc.x, npc.inter.z - npc.z);
      const st = npc.axis === "z" ? ph.ns : ph.ew;
      const stopAt = 12.5;
      if (st === "R" && idist > stopAt && idist < 42) {
        desired = Math.min(desired, clamp((idist - stopAt) * 0.55, 0, npc.cruise));
      } else if (st === "Y" && idist > 20 && idist < 42) {
        desired = Math.min(desired, clamp((idist - stopAt) * 0.55, 0, npc.cruise));
      }
      if (idist < 30 && npc.phase === "approach") {
        const opts = exitsAt(npc.axis, npc.streetIdx, npc.dir, npc.inter);
        let exit = opts[0];
        if (opts.length > 1 && rng() < 0.62) exit = opts[Math.floor(rng() * opts.length)];
        npc.exit = exit;
        npc.target = exitPoint(exit, npc.inter);
        npc.phase = "exit";
      }
    }

    /* car ahead: other NPCs + player */
    const fx = Math.sin(npc.yaw), fz = Math.cos(npc.yaw);
    const consider = (ox, oz, ospeed) => {
      const relx = ox - npc.x, relz = oz - npc.z;
      const ahead = relx * fx + relz * fz;
      if (ahead < 0.5 || ahead > 15) return;
      const lat = Math.abs(relx * fz - relz * fx);
      if (lat > 2.4) return;
      const lim = Math.max(0, ospeed) * clamp((ahead - 3.5) / 7, 0, 1);
      if (lim < desired) desired = lim;
    };
    for (const o of npcs) {
      if (o === npc || o.knock > 0) continue;
      consider(o.x, o.z, o.speed);
    }
    if (player) consider(player.x, player.z, player.speed);

    const accel = desired > npc.speed ? 3.2 : 8.5;
    npc.speed += clamp(desired - npc.speed, -accel * dt * 2.4, accel * dt);
    if (npc.speed < 0.02 && desired === 0) npc.speed = 0;
    npc.x += fx * npc.speed * dt;
    npc.z += fz * npc.speed * dt;

    /* player contact */
    if (player) {
      const pdx = npc.x - player.x;
      const pdz = npc.z - player.z;
      const pd = Math.hypot(pdx, pdz);
      if (pd < 3.4 && pd > 0.001) {
        const pSpeed = Math.hypot(player.vx, player.vz);
        npc.knock = 1.3;
        npc.vx = (pdx / pd) * pSpeed * 0.55 + player.vx * 0.35;
        npc.vz = (pdz / pd) * pSpeed * 0.55 + player.vz * 0.35;
        npc.spin = (rng() < 0.5 ? -1 : 1) * (2.5 + rng() * 3) * (pSpeed > 6 ? 1 : 0.4);
        player.vx *= 0.62;
        player.vz *= 0.62;
        if (race) {
          race.rig.addTrauma(clamp(0.25 + pSpeed * 0.02, 0.25, 0.8));
          race.effects.impact(npc.x, 0.7, npc.z, -pdx / pd, -pdz / pd, 0.9);
        }
        audio.crash(clamp(0.3 + pSpeed / 30, 0.3, 1));
      }
    }

    if (distT < 9 && npc.phase === "exit" && npc.exit) {
      npc.axis = npc.exit.axis;
      npc.streetIdx = npc.exit.streetIdx;
      npc.dir = npc.exit.dir;
      npc.inter = nextIntersection(npc.axis, npc.streetIdx, npc.dir, npc);
      npc.phase = "approach";
      npc.exit = null;
      const dx2 = npc.axis === "x" ? npc.dir : 0;
      const dz2 = npc.axis === "z" ? npc.dir : 0;
      const [rx2, rz2] = rightOf(dx2, dz2);
      npc.target = { x: npc.inter.x + rx2 * LANE, z: npc.inter.z + rz2 * LANE };
    }

    const distP = player ? Math.hypot(npc.x - player.x, npc.z - player.z) : 0;
    if (player && distP > 320) spawnNpc(npc, false);

    car.group.position.set(npc.x, 0, npc.z);
    car.group.rotation.y = npc.yaw;
    const braking = desired < npc.speed - 0.5;
    car.update(dt, { speed: npc.speed, steer: clamp(yawErr * 1.4, -1, 1), brake: braking, boost: 0, drift: 0, topSpeed: npc.cruise + 2 });
  }

  /* ================= pedestrians ================= */
  const PEDCOUNT = 40;
  const pedMesh = new THREE.InstancedMesh(
    pedestrianGeometry(),
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9 }),
    PEDCOUNT
  );
  pedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pedMesh.frustumCulled = false;
  group.add(pedMesh);

  const peds = [];
  function pedWalkTarget(p) {
    const c = p.corner;
    return { x: p.bx + c[0] * (BLOCK / 2 - 1.4), z: p.bz + c[1] * (BLOCK / 2 - 1.4) };
  }
  function spawnPed(p, initial) {
    const px = player ? player.x : 0;
    const pz = player ? player.z : 380;
    for (let tries = 0; tries < 20; tries++) {
      const bi = clamp(Math.round((px + (rng() - 0.5) * 300) / SP - 0.5), -GRID, GRID - 1);
      const bj = clamp(Math.round((pz + (rng() - 0.5) * 300) / SP - 0.5), -GRID, GRID - 1);
      const bx = (bi + 0.5) * SP;
      const bz = (bj + 0.5) * SP;
      const d = Math.hypot(bx - px, bz - pz);
      if (initial || (d > 45 && d < 170)) {
        p.bx = bx; p.bz = bz;
        break;
      }
      if (tries === 19) { p.bx = bx; p.bz = bz; }
    }
    p.corner = [rng() < 0.5 ? -1 : 1, rng() < 0.5 ? -1 : 1];
    const t = pedWalkTarget(p);
    p.x = t.x + (rng() - 0.5) * 8;
    p.z = t.z + (rng() - 0.5) * 8;
    p.y = 0.14;
    p.yaw = rng() * TAU;
    p.speed = 1.15 + rng() * 0.85;
    p.mode = "walk";
    p.vx = p.vy = p.vz = 0;
    p.rx = p.rz = 0;
    p.spinX = p.spinZ = 0;
    p.timer = 0;
    p.phase = rng() * TAU;
  }
  for (let i = 0; i < PEDCOUNT; i++) {
    const p = { x: 0, z: 0, y: 0.14, yaw: 0, speed: 1.4, bx: 0, bz: 0, corner: [1, 1], mode: "walk", vx: 0, vy: 0, vz: 0, rx: 0, rz: 0, spinX: 0, spinZ: 0, timer: 0, phase: 0 };
    spawnPed(p, true);
    peds.push(p);
    pedMesh.setColorAt(i, _c.setHex(PED_COLORS[i % PED_COLORS.length]));
  }
  if (pedMesh.instanceColor) pedMesh.instanceColor.needsUpdate = true;

  const _pq = new THREE.Quaternion();
  const _pe = new THREE.Euler();
  function updatePed(p, i, dt, time) {
    if (p.mode === "walk") {
      const t = pedWalkTarget(p);
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 1.2) {
        // advance around the block perimeter
        if (p.corner[0] !== 0 && Math.abs(dx) < 2) { /* at edge */ }
        if (Math.abs(p.x - (p.bx + p.corner[0] * (BLOCK / 2 - 1.4))) < 1.6 && p.corner[1] !== 0 && rng() < 0.6) {
          p.corner = [p.corner[0], -p.corner[1]];
        } else if (Math.abs(p.z - (p.bz + p.corner[1] * (BLOCK / 2 - 1.4))) < 1.6) {
          p.corner = [-p.corner[0], p.corner[1]];
        } else {
          p.corner = [-p.corner[0], p.corner[1]];
        }
      } else {
        const ty = Math.atan2(dx, dz);
        p.yaw = angleLerp(p.yaw, ty, clamp(dt * 3.2, 0, 1));
        p.x += Math.sin(p.yaw) * p.speed * dt;
        p.z += Math.cos(p.yaw) * p.speed * dt;
      }
      p.phase += dt * p.speed * 4.4;
      p.y = 0.14 + Math.abs(Math.sin(p.phase)) * 0.055;
      p.rx = damp(p.rx, 0, 8, dt);
      p.rz = damp(p.rz, Math.sin(p.phase) * 0.05, 8, dt);

      if (player) {
        const pdx = p.x - player.x;
        const pdz = p.z - player.z;
        const pd2 = pdx * pdx + pdz * pdz;
        const ps = Math.hypot(player.vx, player.vz);
        if (pd2 < 6.0 && ps > 2.2) {
          p.mode = "fly";
          p.vx = player.vx * 0.55 + (rng() - 0.5) * 3;
          p.vz = player.vz * 0.55 + (rng() - 0.5) * 3;
          p.vy = 5.2 + ps * 0.16;
          p.spinX = (rng() - 0.5) * 7;
          p.spinZ = (rng() - 0.5) * 7;
          p.timer = 0;
          if (race) race.rig.addTrauma(0.12);
          audio.crash(0.28);
        }
      }
    } else if (p.mode === "fly") {
      p.timer += dt;
      p.vy -= 15.5 * dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y += p.vy * dt;
      p.rx += p.spinX * dt;
      p.rz += p.spinZ * dt;
      if (p.y <= 0.14) {
        p.y = 0.14;
        if (Math.abs(p.vy) > 2.4) {
          p.vy = -p.vy * 0.34;
          p.vx *= 0.55;
          p.vz *= 0.55;
          p.spinX *= 0.5;
          p.spinZ *= 0.5;
        } else {
          p.mode = "down";
          p.timer = 0;
          p.vy = 0;
        }
      }
    } else {
      // down: settle flat, wait, respawn far from the scene of the crime
      p.timer += dt;
      const flatX = Math.round(p.rx / (Math.PI / 2)) * (Math.PI / 2);
      p.rx = damp(p.rx, flatX, 5, dt);
      p.rz = damp(p.rz, 0, 5, dt);
      if (p.timer > 3.2) spawnPed(p, false);
    }

    _pe.set(p.rx, p.yaw, p.rz);
    _pq.setFromEuler(_pe);
    _m.compose(_v.set(p.x, p.y, p.z), _pq, _s.set(1, 1, 1));
    pedMesh.setMatrixAt(i, _m);
  }

  /* ================= player collision ================= */
  let hitCd = 0;
  function collidePlayer(st) {
    if (!st) return;
    const fx = Math.sin(st.yaw), fz = Math.cos(st.yaw);
    const circles = [
      { x: st.x + fx * 1.35, z: st.z + fz * 1.35, r: 1.04 },
      { x: st.x - fx * 1.35, z: st.z - fz * 1.35, r: 1.04 },
    ];
    let hit = false;
    let hx = 0, hz = 0, hnx = 0, hnz = 0, hvn = 0;
    for (const c of circles) {
      for (const b of collidersBox) {
        if (c.x < b.minX - 3 || c.x > b.maxX + 3 || c.z < b.minZ - 3 || c.z > b.maxZ + 3) continue;
        const qx = clamp(c.x, b.minX, b.maxX);
        const qz = clamp(c.z, b.minZ, b.maxZ);
        let dx = c.x - qx;
        let dz = c.z - qz;
        let d2 = dx * dx + dz * dz;
        if (d2 < c.r * c.r) {
          let nx, nz, push;
          if (d2 > 1e-6) {
            const d = Math.sqrt(d2);
            nx = dx / d; nz = dz / d;
            push = c.r - d;
          } else {
            const left = c.x - b.minX, right = b.maxX - c.x;
            const top = c.z - b.minZ, bot = b.maxZ - c.z;
            const m = Math.min(left, right, top, bot);
            if (m === left) { nx = -1; nz = 0; push = left + c.r; }
            else if (m === right) { nx = 1; nz = 0; push = right + c.r; }
            else if (m === top) { nx = 0; nz = -1; push = top + c.r; }
            else { nx = 0; nz = 1; push = bot + c.r; }
          }
          st.x += nx * push;
          st.z += nz * push;
          const vn = st.vx * nx + st.vz * nz;
          if (vn < 0) {
            st.vx -= nx * vn * 1.45;
            st.vz -= nz * vn * 1.45;
            st.vx *= 0.68;
            st.vz *= 0.68;
            if (!hit || -vn > hvn) { hit = true; hx = c.x + nx * 0.4; hz = c.z + nz * 0.4; hnx = nx; hnz = nz; hvn = -vn; }
          }
        }
      }
      for (const col of collidersCircle) {
        const dx = c.x - col.x;
        if (dx > 4 || dx < -4) continue;
        const dz = c.z - col.z;
        if (dz > 4 || dz < -4) continue;
        const rr = c.r + col.r;
        const d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const nx = dx / d, nz = dz / d;
          const push = rr - d;
          st.x += nx * push;
          st.z += nz * push;
          const vn = st.vx * nx + st.vz * nz;
          if (vn < 0) {
            st.vx -= nx * vn * 1.3;
            st.vz -= nz * vn * 1.3;
            st.vx *= 0.8;
            st.vz *= 0.8;
            if (!hit || -vn > hvn) { hit = true; hx = c.x; hz = c.z; hnx = nx; hnz = nz; hvn = -vn; }
          }
        }
      }
    }
    if (hit && hitCd <= 0) {
      hitCd = 0.28;
      if (race) {
        race.rig.addTrauma(clamp(0.2 + hvn * 0.03, 0.2, 0.85));
        race.effects.impact(hx, 0.55, hz, hnx, hnz, clamp(0.3 + hvn / 18, 0.3, 1));
      }
      audio.crash(clamp(0.25 + hvn / 22, 0.25, 1));
    }
  }

  /* ================= track API ================= */
  const startSample = {
    x: -LANE, z: 380, tx: 0, tz: -1, nx: -1, nz: 0,
    idx: 0, curvature: 0, progress: 0,
  };
  let time = 0;

  return {
    def,
    theme,
    group,
    freeRoam: true,
    samples: [],
    tangents: [],
    normals: [],
    curv: [],
    N: 0,
    length: EXTENT * 2,
    segLen: 1,
    width: BARRIER * 2,
    half: BARRIER,
    runoff: 0,
    barrierOff: BARRIER,
    pads,
    stands: [],
    startLights: [],
    startLightPanel: null,
    start: { x: -LANE, z: 380, yaw: Math.PI, sample: startSample },
    isClear: () => true,
    setStartLights() {},
    sampleAt() {
      return { ...startSample, t: new THREE.Vector3(0, 0, -1) };
    },
    sampleAtDistance(dist) {
      return { ...startSample, progress: dist };
    },
    bindPlayer(p, r) {
      player = p;
      race = r;
      for (const npc of npcs) spawnNpc(npc, true);
      for (const ped of peds) spawnPed(ped, true);
    },
    debugCity: { npcs, peds, signalPhase: () => signalPhase(time) },
    collidePlayer,
    update(dt) {
      time += dt;
      hitCd = Math.max(0, hitCd - dt);
      const ph = signalPhase(time);
      applySignalPhase(ph);
      for (let i = 0; i < npcs.length; i++) updateNpc(npcs[i], dt, ph);
      for (let i = 0; i < peds.length; i++) {
        const p = peds[i];
        if (p.mode === "walk" && player && Math.hypot(p.x - player.x, p.z - player.z) > 185) {
          spawnPed(p, false);
        }
        updatePed(p, i, dt, time);
      }
      pedMesh.instanceMatrix.needsUpdate = true;
      for (const pm of padMats) pm.opacity = 0.62 + Math.sin(time * 5) * 0.2;
      // pad cooldowns are ticked by Race._padsPlayer
    },
  };
}
