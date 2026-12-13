import * as THREE from "three";
import { TAU, clamp, damp } from "./util.js";
import { flameTexture, glowTexture, headlightTexture, numberTexture } from "./textures.js";
import { hexCss } from "./util.js";

/* ==========================================================================
   HERO CARS — three hand-shaped bodies with lofted panels, real wheel arches
   and a separate glass canopy. The 911, the cyan wedge and the Supra each
   get their own silhouette, fender peaks, light signature and exhausts.
   ========================================================================== */

const HERO = {
  nine11: {
    L: 4.52, W: 1.92, wb: 2.45, wr: 0.34, ww: 0.30,
    floor: 0.18, archR: 0.40, archY: 0.35, stance: 0.02,
    plan: [
      [-2.26, 0.90], [-2.18, 0.955], [-2.04, 1.005], [-1.80, 1.04],
      [-1.225, 1.075], [-0.90, 1.02], [-0.30, 0.98], [0.30, 0.98],
      [0.85, 1.005], [1.225, 1.06], [1.60, 1.02], [1.90, 0.965],
      [2.12, 0.925], [2.26, 0.885],
    ],
    top: [
      [-2.26, 0.80], [-2.20, 0.855], [-2.06, 0.905], [-1.80, 0.935],
      [-1.55, 0.945], [-1.225, 0.955], [-0.90, 0.91], [-0.40, 0.865],
      [0.20, 0.855], [0.62, 0.833], [0.90, 0.825], [1.225, 0.90],
      [1.55, 0.865], [1.85, 0.815], [2.05, 0.765], [2.18, 0.725],
      [2.26, 0.685],
    ],
    dip: [
      [-2.26, 0.01], [-1.90, 0.035], [-1.55, 0.06], [-1.225, 0.075],
      [-0.90, 0.035], [-0.40, 0.0], [0.30, 0.005], [0.90, 0.035],
      [1.225, 0.105], [1.60, 0.095], [1.90, 0.06], [2.18, 0.02], [2.26, 0.0],
    ],
    cabin: {
      cw: 0.70,
      roof: [
        [0.62, 0.842], [0.46, 0.975], [0.24, 1.13], [0.02, 1.215],
        [-0.35, 1.235], [-0.75, 1.205], [-1.15, 1.13], [-1.50, 1.04],
        [-1.70, 0.985], [-1.78, 0.947],
      ],
      windshield: [0.22, 0.62],
      side: [-1.12, 0.20],
      split: -0.55,
      backlight: [-1.78, -1.20],
      mirrorZ: 0.46,
    },
  },

  wedge: {
    L: 4.60, W: 2.00, wb: 2.64, wr: 0.335, ww: 0.325,
    floor: 0.15, archR: 0.40, archY: 0.345, stance: 0.055,
    plan: [
      [-2.30, 0.90], [-2.22, 0.95], [-2.06, 1.005], [-1.80, 1.05],
      [-1.32, 1.09], [-1.05, 1.035], [-0.50, 0.98], [0.10, 0.98],
      [0.65, 1.02], [1.10, 1.06], [1.32, 1.075], [1.60, 1.04],
      [1.95, 0.975], [2.18, 0.915], [2.30, 0.86],
    ],
    top: [
      [-2.30, 0.74], [-2.22, 0.815], [-2.10, 0.875], [-1.90, 0.915],
      [-1.60, 0.935], [-1.32, 0.945], [-1.05, 0.90], [-0.60, 0.805],
      [-0.20, 0.765], [0.30, 0.755], [0.75, 0.765], [1.10, 0.825],
      [1.32, 0.885], [1.55, 0.84], [1.85, 0.75], [2.10, 0.66],
      [2.24, 0.58], [2.30, 0.51],
    ],
    dip: [
      [-2.30, 0.015], [-1.90, 0.07], [-1.60, 0.12], [-1.32, 0.125],
      [-1.05, 0.07], [-0.60, 0.015], [0.0, 0.0], [0.5, 0.0],
      [0.9, 0.02], [1.10, 0.06], [1.32, 0.075], [1.60, 0.05],
      [1.9, 0.02], [2.30, 0.0],
    ],
    cabin: {
      cw: 0.66,
      roof: [
        [0.80, 0.762], [0.62, 0.875], [0.40, 0.985], [0.14, 1.04],
        [-0.18, 1.06], [-0.52, 1.04], [-0.82, 0.995], [-1.05, 0.955],
        [-1.22, 0.925], [-1.30, 0.898],
      ],
      windshield: [0.34, 0.80],
      side: [-0.98, 0.28],
      split: -0.45,
      backlight: [-1.28, -1.02],
      mirrorZ: 0.50,
    },
  },

  supra: {
    L: 4.50, W: 1.94, wb: 2.54, wr: 0.34, ww: 0.305,
    floor: 0.19, archR: 0.40, archY: 0.35, stance: 0.035,
    plan: [
      [-2.26, 0.86], [-2.18, 0.93], [-2.02, 0.99], [-1.80, 1.03],
      [-1.27, 1.06], [-0.90, 1.01], [-0.30, 0.975], [0.30, 0.975],
      [0.80, 1.005], [1.27, 1.055], [1.60, 1.02], [1.90, 0.965],
      [2.12, 0.915], [2.26, 0.865],
    ],
    top: [
      [-2.26, 0.80], [-2.18, 0.86], [-2.02, 0.905], [-1.80, 0.94],
      [-1.55, 0.955], [-1.27, 0.965], [-0.90, 0.92], [-0.30, 0.875],
      [0.25, 0.862], [0.65, 0.845], [0.95, 0.828], [1.27, 0.90],
      [1.55, 0.85], [1.85, 0.785], [2.05, 0.72], [2.20, 0.645],
      [2.26, 0.585],
    ],
    dip: [
      [-2.26, 0.015], [-1.90, 0.04], [-1.55, 0.055], [-1.27, 0.06],
      [-0.90, 0.025], [-0.30, 0.0], [0.30, 0.005], [0.95, 0.03],
      [1.27, 0.095], [1.60, 0.09], [1.90, 0.06], [2.20, 0.02], [2.26, 0.0],
    ],
    cabin: {
      cw: 0.72,
      roof: [
        [0.55, 0.852], [0.36, 0.985], [0.12, 1.125], [-0.18, 1.19],
        [-0.50, 1.19], [-0.85, 1.15], [-1.15, 1.075], [-1.32, 1.0],
        [-1.40, 0.93],
      ],
      windshield: [0.18, 0.55],
      side: [-1.12, 0.14],
      split: -0.55,
      backlight: [-1.40, -1.18],
      mirrorZ: 0.42,
    },
  },
};

for (const d of Object.values(HERO)) {
  d.planMax = Math.max(...d.plan.map((p) => p[1]));
  d.cabin.roof.sort((a, b) => a[0] - b[0]);
}

/* --------------------------------------------------------------------------
   Curve + anchor helpers
   -------------------------------------------------------------------------- */

function sample(points, t, sharp = 0) {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [t1, v1] = points[i];
    if (t <= t1) {
      const [t0, v0] = points[i - 1];
      const u = (t - t0) / Math.max(0.0001, t1 - t0);
      const smooth = u * u * (3 - 2 * u);
      const k = smooth + (u - smooth) * sharp;
      return v0 + (v1 - v0) * k;
    }
  }
  return points[points.length - 1][1];
}

function bodyTop(data, z) {
  return sample(data.top, z, 0.55);
}

function bodyHalf(data, z) {
  return (sample(data.plan, z) / data.planMax) * data.W * 0.5;
}

function crownAmount(data, z) {
  return Math.max(0.014, sample(data.dip, z));
}

/* Flat hood/deck across the middle, rounded only near the fender shoulder. */
function deckFactor(ax) {
  const t = clamp((ax - 0.72) / 0.24, 0, 1);
  return 1 - t * t;
}

function deckY(data, z, x) {
  const hw = bodyHalf(data, z);
  const ax = clamp(Math.abs(x) / hw, 0, 1);
  return bodyTop(data, z) - crownAmount(data, z) * deckFactor(ax);
}

/* Elliptical wheel opening: meets the rocker at the ends, clears the tyre. */
function archLine(data, z) {
  const { floor, wb, archR, archY } = data;
  const wheelZ = wb / 2;
  const reach = archR * 1.16;
  const top = archY + archR - 0.022;
  let y = floor;
  for (const zc of [wheelZ, -wheelZ]) {
    const dz = Math.abs(z - zc);
    if (dz >= reach) continue;
    const k = Math.sqrt(Math.max(0, 1 - (dz / reach) ** 2));
    y = Math.max(y, floor + (top - floor) * k);
  }
  return y;
}

/* --------------------------------------------------------------------------
   Lofted body shell — vertical side skin with a shoulder crease, a separate
   crowned deck and a real arch opening at full body width.
   -------------------------------------------------------------------------- */

function buildBody(data, paint) {
  const { L, floor } = data;
  const halfL = L / 2;
  const N = 80;

  const rings = [];
  for (let i = 0; i <= N; i++) {
    const z = -halfL + (i / N) * L;
    const hw = bodyHalf(data, z);
    const topY = bodyTop(data, z);
    const crown = crownAmount(data, z);
    const bot = archLine(data, z);
    const span = Math.max(0.06, topY - bot);

    // Right side skin: arch lip -> shoulder chamfer.
    const ring = [
      [hw * 0.875, bot + 0.004],
      [hw * 0.955, bot + 0.016],
      [hw * 0.992, bot + span * 0.22],
      [hw, bot + span * 0.46],
      [hw * 0.994, bot + span * 0.70],
      [hw * 0.970, topY - Math.min(0.075, span * 0.13)],
      [hw * 0.940, topY - 0.010],
    ];
    // Deck: duplicated shoulder vertices keep the crease crisp.
    ring.push([hw * 0.940, topY - 0.010]);
    const steps = 8;
    for (let s = 1; s < steps; s++) {
      const x = hw * 0.94 * (1 - (2 * s) / steps);
      const ax = Math.abs(x) / hw;
      ring.push([x, topY - crown * deckFactor(ax)]);
    }
    ring.push([-hw * 0.940, topY - 0.010]);
    for (let k = 6; k >= 0; k--) {
      ring.push([-Math.abs(ring[k][0]), ring[k][1]]);
    }

    rings.push({ z, ring });
  }

  // Rounded nose/tail edge: one chamfer ring keeps the fascia wide.
  const shrinkRing = (ring, kx, ky) => {
    let cy = 0;
    for (const pt of ring) cy += pt[1];
    cy /= ring.length;
    return ring.map(([x, y]) => [x * kx, cy + (y - cy) * ky]);
  };
  const frontRing = rings[rings.length - 1].ring;
  rings.push({ z: halfL + 0.028, ring: shrinkRing(frontRing, 0.975, 0.94) });
  const rearRing = rings[0].ring;
  rings.unshift({ z: -halfL - 0.028, ring: shrinkRing(rearRing, 0.975, 0.94) });

  const ringLen = rings[0].ring.length;
  const pos = [];
  for (const { z, ring } of rings) {
    for (const [x, y] of ring) pos.push(x, y, z);
  }

  const idx = [];
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
  for (let i = 0; i < rings.length - 1; i++) {
    const ra = rings[i].ring;
    const rb = rings[i + 1].ring;
    for (let j = 0; j < ringLen - 1; j++) {
      if (same(ra[j], ra[j + 1])) continue;
      const a = i * ringLen + j;
      const b = (i + 1) * ringLen + j;
      const c = i * ringLen + j + 1;
      const d = (i + 1) * ringLen + j + 1;
      idx.push(a, c, b, b, c, d);
    }
  }

  // Small caps close the tapered nose and tail; details sit on the ends.
  const capFor = (ringIndex, z, front) => {
    const center = pos.length / 3;
    const r = rings[ringIndex].ring;
    let cy = 0;
    for (const pt of r) cy += pt[1];
    cy /= r.length;
    pos.push(0, cy, z);
    const base = ringIndex * ringLen;
    for (let j = 0; j < ringLen; j++) {
      const j2 = (j + 1) % ringLen;
      if (same(r[j], r[j2])) continue;
      if (front) idx.push(center, base + j, base + j2);
      else idx.push(center, base + j2, base + j);
    }
  };
  capFor(rings.length - 1, halfL + 0.042, true);
  capFor(0, -halfL - 0.042, false);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, paint);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/* --------------------------------------------------------------------------
   Lofted canopy + flush glass panels
   -------------------------------------------------------------------------- */

function canopyPoint(data, z, phi, out, inflate = 0) {
  const cd = data.cabin;
  const zR = cd.roof[0][0];
  const zF = cd.roof[cd.roof.length - 1][0];
  const base = deckY(data, z, cd.cw) - 0.012;
  const roof = Math.max(sample(cd.roof, z), base + 0.02);
  const e = Math.min(z - zR, zF - z);
  const k = clamp(e / 0.32, 0, 1);
  const taper = 0.90 + 0.10 * Math.sqrt(k);
  const w = cd.cw * taper + inflate;
  const b = base + inflate * 0.55;
  // Superellipse section: flatter roof, more upright glass, beltline flare.
  const s = Math.sin(phi);
  const c = Math.cos(phi);
  const sx = Math.sign(s) * Math.abs(s) ** 0.8;
  const cy = Math.sign(c) * Math.abs(c) ** 1.5;
  const flare = 1 + 0.07 * clamp(-c, 0, 1);
  out.set(w * sx * flare, b + (roof - b) * cy, z);
  return out;
}

function buildCanopy(data, paint, glass, carbon) {
  const cd = data.cabin;
  const zR = cd.roof[0][0];
  const zF = cd.roof[cd.roof.length - 1][0];
  const N = 30;
  const M = 9;
  const cols = M * 2 + 1;
  const pos = [];

  for (let i = 0; i <= N; i++) {
    const z = zR + (i / N) * (zF - zR);
    const p = new THREE.Vector3();
    for (let m = 0; m < cols; m++) {
      const phi = ((m - M) / M) * (Math.PI / 2);
      canopyPoint(data, z, phi, p);
      pos.push(p.x, p.y, p.z);
    }
  }

  const idx = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = i * cols + j + 1;
      const d = (i + 1) * cols + j + 1;
      idx.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const group = new THREE.Group();
  const shell = new THREE.Mesh(geo, paint);
  shell.name = "heroCanopy";
  shell.castShadow = true;
  shell.receiveShadow = true;
  group.add(shell);

  const wind = cd.windshield;
  addGlassPatch(group, data, wind[1] - 0.018, wind[0] + 0.018, -1.07, 1.07, carbon, 0.005, 18, 12);
  addGlassPatch(group, data, wind[1] - 0.032, wind[0] + 0.032, -0.97, 0.97, glass, 0.013, 18, 12);

  const back = cd.backlight;
  addGlassPatch(group, data, back[0] + 0.018, back[1] - 0.018, -1.0, 1.0, carbon, 0.005, 16, 12);
  addGlassPatch(group, data, back[0] + 0.034, back[1] - 0.034, -0.9, 0.9, glass, 0.013, 16, 12);

  const side = cd.side;
  const split = cd.split;
  const panes = [
    [split + 0.050, side[1] - 0.035],
    [side[0] + 0.035, split - 0.050],
  ];
  for (const sideSign of [-1, 1]) {
    for (const [z0, z1] of panes) {
      const p0 = sideSign < 0 ? -1.36 : 0.38;
      const p1 = sideSign < 0 ? -0.38 : 1.36;
      addGlassPatch(group, data, z0, z1, p0 - 0.025, p1 + 0.025, carbon, 0.004, 14, 8);
      addGlassPatch(group, data, z0 + 0.016, z1 - 0.016, p0, p1, glass, 0.011, 14, 8);
    }
    // B-pillar trim
    addGlassPatch(
      group, data, split - 0.030, split + 0.030,
      sideSign < 0 ? -1.38 : 0.36, sideSign < 0 ? -0.36 : 1.38,
      carbon, 0.014, 4, 8
    );
  }

  return group;
}

function addGlassPatch(parent, data, z0, z1, phi0, phi1, mat, offset, segZ, segP) {
  const zA = Math.min(z0, z1);
  const zB = Math.max(z0, z1);
  const pa = Math.min(phi0, phi1);
  const pb = Math.max(phi0, phi1);
  const cols = segP + 1;
  const pos = [];
  const idx = [];
  const p = new THREE.Vector3();

  for (let i = 0; i <= segZ; i++) {
    const z = zA + ((zB - zA) * i) / segZ;
    for (let j = 0; j <= segP; j++) {
      const phi = pa + ((pb - pa) * j) / segP;
      canopyPoint(data, z, phi, p, offset);
      pos.push(p.x, p.y, p.z);
    }
  }

  for (let i = 0; i < segZ; i++) {
    for (let j = 0; j < segP; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = i * cols + j + 1;
      const d = (i + 1) * cols + j + 1;
      idx.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = mat.isMeshPhysicalMaterial ? "heroGlass" : "heroTrim";
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

/* --------------------------------------------------------------------------
   Materials
   -------------------------------------------------------------------------- */

function makeMaterials(spec) {
  const paint = new THREE.MeshPhysicalMaterial({
    color: spec.paint,
    metalness: 0.45,
    roughness: 0.28,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
    envMapIntensity: 1.55,
  });
  const paint2 = new THREE.MeshStandardMaterial({
    color: spec.paint2, metalness: 0.5, roughness: 0.42, envMapIntensity: 1.2,
  });
  const accent = new THREE.MeshStandardMaterial({
    color: spec.accent, metalness: 0.4, roughness: 0.34,
    emissive: spec.accent, emissiveIntensity: 0.16,
  });
  const trim = new THREE.MeshStandardMaterial({
    color: 0x0b0c0f, metalness: 0.25, roughness: 0.68,
  });
  const carbon = new THREE.MeshStandardMaterial({
    color: 0x16171c, metalness: 0.6, roughness: 0.32, envMapIntensity: 1.35,
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xb8bec7, metalness: 1, roughness: 0.17, envMapIntensity: 1.8,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x0a121d, metalness: 0.2, roughness: 0.06,
    clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.35,
    side: THREE.DoubleSide,
  });
  const head = new THREE.MeshStandardMaterial({
    color: 0x0a0b0e, emissive: 0xfff3d2, emissiveIntensity: 2.1,
    roughness: 0.16, metalness: 0.1,
  });
  const led = new THREE.MeshBasicMaterial({ color: 0xdfe9f5, toneMapped: false });
  const ledWarm = new THREE.MeshBasicMaterial({ color: 0xffe7b8, toneMapped: false });
  const amber = new THREE.MeshStandardMaterial({
    color: 0x2a1204, emissive: 0xff8a1e, emissiveIntensity: 1.6, roughness: 0.3,
  });
  const brake = new THREE.MeshStandardMaterial({
    color: 0x0b0404, emissive: 0xff1d14, emissiveIntensity: 1.7,
    roughness: 0.3, metalness: 0.1,
  });
  const reverse = new THREE.MeshStandardMaterial({
    color: 0x0a0a0c, emissive: 0xdff6ff, emissiveIntensity: 1.2, roughness: 0.3,
  });
  const tire = new THREE.MeshStandardMaterial({
    color: 0x0a0a0d, roughness: 0.88, metalness: 0.02,
  });
  const rim = new THREE.MeshStandardMaterial({
    color: spec.rim, metalness: 0.9, roughness: 0.22, envMapIntensity: 1.7,
  });
  return { paint, paint2, accent, trim, carbon, chrome, glass, head, led, ledWarm, amber, brake, reverse, tire, rim };
}

/* --------------------------------------------------------------------------
   Wheels + wheel wells
   -------------------------------------------------------------------------- */

function buildWheel(data, mats, side, spokeCount, rimStyle) {
  const { wr, ww } = data;
  const hw = ww / 2;
  const g = new THREE.Group();

  const profile = [
    new THREE.Vector2(wr * 0.73, -hw * 0.82),
    new THREE.Vector2(wr * 0.93, -hw * 0.90),
    new THREE.Vector2(wr * 0.98, -hw * 0.66),
    new THREE.Vector2(wr, -hw * 0.30),
    new THREE.Vector2(wr, hw * 0.30),
    new THREE.Vector2(wr * 0.98, hw * 0.66),
    new THREE.Vector2(wr * 0.93, hw * 0.90),
    new THREE.Vector2(wr * 0.73, hw * 0.82),
  ];
  const tireGeo = new THREE.LatheGeometry(profile, 36);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, mats.tire);
  tire.castShadow = true;
  g.add(tire);

  const rimGroup = new THREE.Group();
  const faceX = side * ww * 0.435;
  const lipR = wr * 0.74;

  const lip = new THREE.Mesh(new THREE.TorusGeometry(lipR, 0.017, 8, 40), mats.rim);
  lip.rotation.y = Math.PI / 2;
  lip.position.x = faceX;
  rimGroup.add(lip);

  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(lipR, lipR * 0.94, ww * 0.56, 28, 1, true),
    mats.rim
  );
  barrel.rotation.z = Math.PI / 2;
  barrel.position.x = side * ww * 0.09;
  rimGroup.add(barrel);

  const back = new THREE.Mesh(
    new THREE.CircleGeometry(lipR * 0.99, 24),
    new THREE.MeshStandardMaterial({ color: 0x1b1e24, metalness: 0.55, roughness: 0.58 })
  );
  back.rotation.y = (side * Math.PI) / 2;
  back.position.x = -side * ww * 0.04;
  rimGroup.add(back);

  const spokeLen = lipR - wr * 0.12;
  const spokeW = rimStyle === "twin" ? 0.042 : 0.058;
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * TAU;
    const pivot = new THREE.Group();
    pivot.rotation.x = a;
    pivot.position.x = faceX * 0.99;

    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.05, spokeLen, spokeW), mats.rim);
    spoke.position.y = spokeLen / 2 + wr * 0.09;
    pivot.add(spoke);

    if (rimStyle === "twin") {
      const a2 = a + TAU / (spokeCount * 2);
      const sideSpoke = new THREE.Mesh(
        new THREE.BoxGeometry(0.036, spokeLen * 0.94, 0.032),
        mats.rim
      );
      sideSpoke.position.y = spokeLen * 0.49 + wr * 0.09;
      const p2 = new THREE.Group();
      p2.rotation.x = a2;
      p2.position.x = faceX * 0.9;
      p2.add(sideSpoke);
      rimGroup.add(p2);
    }
    rimGroup.add(pivot);
  }

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(wr * 0.145, wr * 0.145, 0.06, 18),
    mats.rim
  );
  hub.rotation.z = Math.PI / 2;
  hub.position.x = faceX + side * 0.012;
  rimGroup.add(hub);
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(wr * 0.06, wr * 0.06, 0.018, 16),
    new THREE.MeshStandardMaterial({ color: 0x101216, metalness: 0.8, roughness: 0.3 })
  );
  cap.rotation.z = Math.PI / 2;
  cap.position.x = faceX + side * 0.026;
  rimGroup.add(cap);

  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(wr * 0.5, wr * 0.5, 0.022, 24),
    new THREE.MeshStandardMaterial({ color: 0x858c96, metalness: 0.92, roughness: 0.42 })
  );
  disc.rotation.z = Math.PI / 2;
  disc.position.x = -side * ww * 0.015;
  rimGroup.add(disc);

  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.05, wr * 0.26, wr * 0.13), mats.accent);
  caliper.position.set(-side * ww * 0.06, wr * 0.3, 0);
  rimGroup.add(caliper);

  g.add(rimGroup);
  return g;
}

function buildWheelWells(parent, data, wheelX) {
  const { wb, archR, archY, ww } = data;
  const wheelZ = wb / 2;
  const wellMat = new THREE.MeshStandardMaterial({
    color: 0x050507, roughness: 0.96, metalness: 0.04, side: THREE.DoubleSide,
  });
  for (const side of [-1, 1]) {
    for (const zc of [wheelZ, -wheelZ]) {
      const liner = new THREE.Mesh(
        new THREE.CylinderGeometry(archR, archR, ww * 1.04, 24, 1, true),
        wellMat
      );
      liner.rotation.z = Math.PI / 2;
      liner.position.set(side * wheelX, archY, zc);
      parent.add(liner);

      const plate = new THREE.Mesh(
        new THREE.CircleGeometry(archR, 24, 0, Math.PI),
        wellMat
      );
      plate.rotation.y = (side * Math.PI) / 2;
      plate.position.set(side * (wheelX - ww * 0.54), archY, zc);
      parent.add(plate);
    }
  }
}

/* --------------------------------------------------------------------------
   Shared small helpers
   -------------------------------------------------------------------------- */

function addBox(parent, w, h, d, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

/* --------------------------------------------------------------------------
   911 — round lamps, fender peaks, full-width tail bar, ducktail
   -------------------------------------------------------------------------- */

function detailNine11(chassis, data, m) {
  const add = (...args) => addBox(chassis, ...args);
  const tips = [];
  const halfL = data.L / 2;

  for (const side of [-1, 1]) {
    const hx = side * 0.575;
    const hy = 0.575;
    const housing = new THREE.Mesh(new THREE.SphereGeometry(0.108, 20, 14), m.trim);
    housing.scale.set(1.0, 0.9, 0.62);
    housing.position.set(hx, hy, 2.22);
    chassis.add(housing);

    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.088, 20, 14), m.head);
    lens.scale.set(1.0, 0.86, 0.4);
    lens.position.set(hx, hy, 2.307);
    chassis.add(lens);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.007, 6, 26), m.led);
    ring.position.set(hx, hy, 2.324);
    chassis.add(ring);

    add(0.23, 0.018, 0.02, m.led, side * 0.60, hy - 0.10, 2.315, 0, side * 0.15, 0);
    add(0.34, 0.13, 0.05, m.trim, side * 0.60, 0.40, 2.312, 0, side * 0.12, 0);
    add(0.26, 0.012, 0.02, m.carbon, side * 0.60, 0.35, 2.324);
  }

  add(0.60, 0.15, 0.05, m.trim, 0, 0.39, 2.318);
  for (let i = 0; i < 3; i++) add(0.52, 0.012, 0.02, m.carbon, 0, 0.33 + i * 0.04, 2.332);
  add(1.44, 0.04, 0.26, m.carbon, 0, 0.185, 2.10, -0.04);

  for (const side of [-1, 1]) {
    const mz = data.cabin.mirrorZ;
    const my = bodyTop(data, mz) + 0.10;
    const mx = bodyHalf(data, mz);
    add(0.04, 0.022, 0.12, m.carbon, side * (mx - 0.12), my - 0.02, mz);
    add(0.10, 0.065, 0.17, m.paint, side * (mx + 0.04), my + 0.02, mz, 0, side * 0.1, 0);

    add(0.10, 0.022, 0.03, m.chrome, side * (bodyHalf(data, 0.02) - 0.02), bodyTop(data, 0.02) - 0.055, 0.02);
    add(0.10, 0.07, 1.75, m.carbon, side * (bodyHalf(data, -0.10) - 0.03), 0.235, -0.10);

    const ix = side * (bodyHalf(data, -0.95) - 0.005);
    add(0.03, 0.15, 0.34, m.trim, ix, 0.655, -0.95, 0, side * 0.06, 0);
    add(0.018, 0.018, 0.30, m.accent, ix + side * 0.012, 0.70, -0.95, 0, side * 0.06, 0);
  }

  const tail = -halfL - 0.05;
  const rw = bodyHalf(data, tail) * 2 - 0.04;
  add(rw, 0.22, 0.04, m.paint2, 0, 0.64, tail);
  add(rw - 0.05, 0.055, 0.04, m.brake, 0, 0.73, tail - 0.015);
  add(rw * 0.34, 0.03, 0.03, m.ledWarm, 0, 0.665, tail - 0.02);
  for (let i = 0; i < 4; i++) {
    add(rw * 0.8, 0.012, 0.03, m.trim, 0, 0.53 - i * 0.024, tail - 0.015);
  }
  add(rw, 0.12, 0.06, m.trim, 0, 0.32, tail + 0.01);
  add(rw - 0.10, 0.08, 0.18, m.carbon, 0, 0.245, tail + 0.05);
  for (let i = -2; i <= 2; i++) {
    add(0.032, 0.13, 0.16, m.carbon, i * 0.28, 0.245, tail + 0.07);
  }

  add(1.30, 0.085, 0.36, m.paint, 0, 0.94, -1.96, 0.16);
  add(1.22, 0.022, 0.30, m.carbon, 0, 0.988, -1.99, 0.16);
  add(0.36, 0.014, 0.03, m.brake, 0, 1.002, -2.06, 0.16);

  tips.push(makeExhaust(chassis, m, -0.40, 0.305, tail + 0.05, { r: 0.07, oval: true }));
  tips.push(makeExhaust(chassis, m, 0.40, 0.305, tail + 0.05, { r: 0.07, oval: true }));

  return { tips };
}

/* --------------------------------------------------------------------------
   WEDGE — low angular nose, Y-lights, side intakes, hex exhausts
   -------------------------------------------------------------------------- */

function detailWedge(chassis, data, m) {
  const add = (...args) => addBox(chassis, ...args);
  const tips = [];
  const halfL = data.L / 2;

  for (const side of [-1, 1]) {
    add(0.32, 0.045, 0.09, m.trim, side * 0.545, 0.585, 2.33, 0, -side * 0.14, side * 0.05);
    add(0.26, 0.016, 0.02, m.ledWarm, side * 0.545, 0.592, 2.35, 0, -side * 0.14, side * 0.05);

    add(0.016, 0.09, 0.02, m.led, side * 0.52, 0.50, 2.36, -0.3);
    add(0.09, 0.015, 0.02, m.led, side * 0.52 + side * 0.030, 0.555, 2.365, -0.3, 0, side * 0.62);
    add(0.09, 0.015, 0.02, m.led, side * 0.52 - side * 0.030, 0.555, 2.365, -0.3, 0, -side * 0.62);

    add(0.50, 0.14, 0.06, m.trim, side * 0.55, 0.285, 2.35, 0, side * 0.18, 0);
    for (let i = 0; i < 3; i++) {
      add(0.38, 0.012, 0.02, m.carbon, side * 0.55, 0.25 + i * 0.04, 2.37, 0, side * 0.18, 0);
    }

    const sx = side * (bodyHalf(data, -0.92) - 0.005);
    add(0.03, 0.24, 0.58, m.trim, sx, 0.56, -0.92, 0, side * 0.05, 0);
    for (let i = 0; i < 3; i++) {
      add(0.02, 0.016, 0.48, m.accent, sx + side * 0.012, 0.49 + i * 0.07, -0.92, 0, side * 0.05, 0);
    }

    const mz = data.cabin.mirrorZ;
    const my = bodyTop(data, mz) + 0.10;
    const mx = bodyHalf(data, mz);
    add(0.04, 0.02, 0.11, m.carbon, side * (mx - 0.10), my - 0.02, mz);
    add(0.085, 0.055, 0.16, m.paint, side * (mx + 0.035), my + 0.015, mz, 0, side * 0.12, side * 0.08);

    add(0.10, 0.06, 1.72, m.carbon, side * (bodyHalf(data, -0.10) - 0.025), 0.205, -0.10);
    add(0.10, 0.02, 0.03, m.chrome, side * (bodyHalf(data, 0.05) - 0.02), bodyTop(data, 0.05) - 0.06, 0.05);

    add(0.015, 0.085, 0.02, m.brake, side * 0.55, 0.625, -2.37, 0.25);
    add(0.085, 0.014, 0.02, m.brake, side * 0.55 + side * 0.028, 0.678, -2.375, 0.25, 0, side * 0.62);
    add(0.085, 0.014, 0.02, m.brake, side * 0.55 - side * 0.028, 0.678, -2.375, 0.25, 0, -side * 0.62);
  }

  add(1.55, 0.04, 0.30, m.carbon, 0, 0.165, 2.13, -0.03);
  for (const side of [-1, 1]) {
    add(0.025, 0.12, 0.28, m.carbon, side * 0.79, 0.24, 2.24);
    add(0.03, 0.09, 0.22, m.carbon, side * 0.70, 0.205, 2.32);
  }
  add(0.62, 0.10, 0.08, m.trim, 0, 0.315, 2.36);
  add(0.26, 0.045, 0.05, m.accent, 0, 0.27, 2.40);

  for (const side of [-1, 1]) {
    add(0.24, 0.014, 0.22, m.trim, side * 0.40, 0.752, 0.62, -0.08);
  }

  for (let i = 0; i < 5; i++) {
    add(0.92, 0.012, 0.06, m.trim, 0, 0.785 + i * 0.006, -1.42 - i * 0.065, -0.03);
  }

  const tail = -halfL + 0.025;
  const rw = bodyHalf(data, tail) * 2 - 0.05;
  add(rw * 0.62, 0.13, 0.04, m.trim, 0, 0.57, tail - 0.06);
  add(rw * 0.82, 0.18, 0.34, m.carbon, 0, 0.24, tail + 0.10);
  for (let i = -2; i <= 2; i++) {
    add(0.035, 0.19, 0.38, m.carbon, i * 0.28, 0.25, tail + 0.06);
  }
  add(rw * 0.8, 0.07, 0.04, m.trim, 0, 0.44, tail - 0.04);

  tips.push(makeExhaust(chassis, m, -0.19, 0.445, tail, { r: 0.085, hex: true }));
  tips.push(makeExhaust(chassis, m, 0.19, 0.445, tail, { r: 0.085, hex: true }));

  const wing = new THREE.Group();
  wing.position.set(0, 0.905, -2.0);
  const plane = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.032, 0.32), m.carbon);
  plane.position.y = 0.075;
  plane.rotation.x = -0.12;
  plane.castShadow = true;
  wing.add(plane);
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.14, 0.38), m.paint2);
    plate.position.set(side * 0.80, 0.08, -0.01);
    wing.add(plate);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.09), m.carbon);
    strut.position.set(side * 0.48, 0.02, 0.02);
    wing.add(strut);
  }
  chassis.add(wing);
  return { tips, wing };
}

/* --------------------------------------------------------------------------
   SUPRA — long hood, J-lights, ducktail, big hoop wing
   -------------------------------------------------------------------------- */

function detailSupra(chassis, data, m) {
  const add = (...args) => addBox(chassis, ...args);
  const tips = [];
  const halfL = data.L / 2;

  for (const side of [-1, 1]) {
    add(0.36, 0.062, 0.09, m.trim, side * 0.545, 0.635, 2.30, 0, -side * 0.12, side * 0.06);
    add(0.28, 0.03, 0.035, m.head, side * 0.545, 0.64, 2.315, 0, -side * 0.12, side * 0.06);
    add(0.19, 0.014, 0.02, m.led, side * 0.50, 0.595, 2.325);
    add(0.016, 0.10, 0.02, m.led, side * 0.41, 0.638, 2.325);
    add(0.065, 0.045, 0.03, m.amber, side * 0.64, 0.585, 2.315);

    add(0.28, 0.13, 0.05, m.trim, side * 0.555, 0.395, 2.32, 0, side * 0.14, 0);
    add(0.20, 0.012, 0.02, m.carbon, side * 0.555, 0.395, 2.332, 0, side * 0.14, 0);

    const mz = data.cabin.mirrorZ;
    const my = bodyTop(data, mz) + 0.10;
    const mx = bodyHalf(data, mz);
    add(0.04, 0.02, 0.11, m.carbon, side * (mx - 0.11), my - 0.02, mz);
    add(0.09, 0.06, 0.17, m.paint, side * (mx + 0.035), my + 0.015, mz, 0, side * 0.1, 0);

    add(0.10, 0.022, 0.03, m.chrome, side * (bodyHalf(data, 0.0) - 0.02), bodyTop(data, 0.0) - 0.06, 0.0);
    add(0.10, 0.068, 1.68, m.carbon, side * (bodyHalf(data, -0.08) - 0.025), 0.225, -0.08);

    const qx = side * (bodyHalf(data, -0.95) - 0.005);
    add(0.03, 0.18, 0.40, m.trim, qx, 0.60, -0.95, 0, side * 0.06, 0);
    add(0.018, 0.03, 0.46, m.accent, qx + side * 0.012, 0.685, -0.95, 0, side * 0.06, 0);

    add(0.54, 0.075, 0.04, m.trim, side * 0.43, 0.79, -2.30, 0, side * 0.05, 0);
    add(0.48, 0.038, 0.025, m.brake, side * 0.43, 0.79, -2.315, 0, side * 0.05, 0);
    add(0.15, 0.03, 0.02, m.brake, side * 0.70, 0.765, -2.315, 0, 0, side * 0.3);
    add(0.09, 0.02, 0.02, m.reverse, side * 0.29, 0.748, -2.325);
  }

  add(0.80, 0.18, 0.08, m.trim, 0, 0.365, 2.315);
  for (let i = 0; i < 4; i++) {
    add(0.68, 0.014, 0.02, m.carbon, 0, 0.305 + i * 0.042, 2.33);
  }
  add(1.46, 0.04, 0.24, m.carbon, 0, 0.205, 2.09, -0.04);
  add(0.32, 0.055, 0.05, m.accent, 0, 0.48, 2.325);

  for (const side of [-1, 1]) {
    add(0.27, 0.014, 0.23, m.trim, side * 0.34, bodyTop(data, 1.70) - 0.004, 1.70, -0.08);
  }

  add(1.54, 0.06, 0.34, m.paint, 0, 0.935, -1.96, 0.16);
  add(1.46, 0.024, 0.28, m.carbon, 0, 0.972, -1.99, 0.16);
  add(0.38, 0.016, 0.03, m.brake, 0, 0.988, -2.05, 0.16);

  const tail = -halfL - 0.05;
  const rw = bodyHalf(data, tail) * 2 - 0.05;
  add(0.84, 0.05, 0.03, m.trim, 0, 0.845, tail + 0.035);
  add(rw * 0.62, 0.16, 0.03, m.trim, 0, 0.60, tail - 0.015);
  add(rw * 0.85, 0.15, 0.30, m.carbon, 0, 0.245, tail + 0.12);
  for (let i = -2; i <= 2; i++) {
    add(0.034, 0.15, 0.28, m.carbon, i * 0.27, 0.245, tail + 0.04);
  }
  add(0.05, 0.05, 0.04, m.brake, 0, 0.43, tail - 0.01);

  // Hoop wing
  const wing = new THREE.Group();
  for (const side of [-1, 1]) {
    const upright = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.24, 0.14), m.carbon);
    upright.position.set(side * 0.55, 1.04, -1.90);
    upright.rotation.x = -0.22;
    upright.castShadow = true;
    chassis.add(upright);
  }
  const blade = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.045, 0.34), m.carbon);
  blade.position.set(0, 1.16, -1.94);
  blade.rotation.x = -0.1;
  blade.castShadow = true;
  chassis.add(blade);
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.36), m.paint);
    plate.position.set(side * 0.84, 1.15, -1.94);
    chassis.add(plate);
  }

  tips.push(makeExhaust(chassis, m, -0.50, 0.29, tail + 0.02, { r: 0.085 }));
  tips.push(makeExhaust(chassis, m, 0.50, 0.29, tail + 0.02, { r: 0.085 }));

  return { tips };
}

/* --------------------------------------------------------------------------
   Exhaust tips + factory
   -------------------------------------------------------------------------- */

function makeExhaust(parent, m, x, y, z, opts = {}) {
  const r = opts.r || 0.075;
  const seg = opts.hex ? 6 : 18;
  const geo = new THREE.CylinderGeometry(r, r * 1.06, 0.2, seg, 1, true);
  if (opts.oval) geo.scale(1.32, 1, 0.72);
  geo.rotateX(Math.PI / 2);
  const tube = new THREE.Mesh(geo, m.chrome);
  tube.position.set(x, y, z - 0.02);
  tube.castShadow = true;
  parent.add(tube);

  const innerGeo = new THREE.CylinderGeometry(r * 0.78, r * 0.78, 0.14, seg, 1);
  if (opts.oval) innerGeo.scale(1.32, 1, 0.72);
  innerGeo.rotateX(Math.PI / 2);
  const inner = new THREE.Mesh(innerGeo, m.trim);
  inner.position.set(x, y, z - 0.04);
  parent.add(inner);
  return new THREE.Vector3(x, y, z - 0.14);
}

export function buildHeroCar(spec, opts = {}) {
  const data = HERO[spec.style];
  if (!data) return null;
  const detail = opts.detail !== false;
  const m = makeMaterials(spec);
  const group = new THREE.Group();
  group.name = "car:" + spec.id;
  const chassis = new THREE.Group();
  group.add(chassis);

  const L = data.L;
  const W = data.W;
  const halfL = L / 2;
  const wheelZ = data.wb / 2;

  const shell = buildBody(data, m.paint);
  chassis.add(shell);
  const cabin = buildCanopy(data, m.paint, m.glass, m.carbon);
  chassis.add(cabin);

  const wheelX = bodyHalf(data, wheelZ) - data.ww * 0.54;
  buildWheelWells(chassis, data, wheelX);

  /* ---- wheels ---- */
  const wheels = [];
  for (const side of [-1, 1]) {
    for (const front of [true, false]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * wheelX, data.wr, front ? wheelZ : -wheelZ);
      const spin = new THREE.Group();
      const wheel = buildWheel(
        data, m, side, 5,
        spec.style === "nine11" ? "twin" : "single"
      );
      wheel.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      spin.add(wheel);
      pivot.add(spin);
      group.add(pivot);
      wheels.push({ pivot, spin, front, radius: data.wr });
    }
  }

  /* ---- signature details ---- */
  let tips = [];
  let wing = null;
  if (detail) {
    const res =
      spec.style === "nine11" ? detailNine11(chassis, data, m) :
      spec.style === "wedge" ? detailWedge(chassis, data, m) :
      detailSupra(chassis, data, m);
    tips = res.tips;
    wing = res.wing || null;

    const tex = numberTexture(spec.number, hexCss(spec.accent));
    const plateMat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2,
    });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.15), plateMat);
    plate.position.set(0, 0.52, -halfL - 0.012);
    plate.rotation.y = Math.PI;
    chassis.add(plate);
  } else {
    tips = [
      makeExhaust(chassis, m, -0.38, 0.31, -halfL + 0.04, { r: 0.07 }),
      makeExhaust(chassis, m, 0.38, 0.31, -halfL + 0.04, { r: 0.07 }),
    ];
  }

  /* ---- nitro jets + underglow ---- */
  const flameTex = flameTexture();
  const coneGeo = new THREE.ConeGeometry(0.26, 1, 14, 1, true);
  coneGeo.rotateX(-Math.PI / 2);
  coneGeo.translate(0, 0, -0.5);

  function jetMat(color) {
    return new THREE.MeshBasicMaterial({
      map: flameTex, color, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide, toneMapped: false,
    });
  }
  const outerMat = jetMat(0x76e4ff);
  const coreMat = jetMat(0xffffff);
  const glowMat = new THREE.SpriteMaterial({
    map: glowTexture(), color: 0xbdf6ff, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });

  const jets = [];
  for (let i = 0; i < tips.length; i++) {
    const base = tips[i] || tips[0];
    const jet = new THREE.Group();
    jet.position.copy(base);
    jet.visible = false;
    const outerCone = new THREE.Mesh(coneGeo, outerMat);
    const coreCone = new THREE.Mesh(coneGeo, coreMat);
    outerCone.frustumCulled = false;
    coreCone.frustumCulled = false;
    const glow = new THREE.Sprite(glowMat);
    glow.scale.set(0.72, 0.72, 1);
    glow.position.z = 0.05;
    jet.add(outerCone, coreCone, glow);
    group.add(jet);
    jets.push({ jet, outerCone, coreCone, glow });
  }

  const popMat = new THREE.MeshBasicMaterial({
    map: flameTex, color: 0xffa23c, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
    side: THREE.DoubleSide, toneMapped: false,
  });
  const popJets = [];
  if (spec.pops) {
    for (const base of tips) {
      const cone = new THREE.Mesh(coneGeo, popMat);
      cone.position.copy(base);
      cone.visible = false;
      cone.frustumCulled = false;
      group.add(cone);
      popJets.push(cone);
    }
  }

  const underglowMat = new THREE.MeshBasicMaterial({
    map: glowTexture(), color: spec.accent, transparent: true, opacity: 0.1,
    blending: THREE.AdditiveBlending, depthWrite: false,
    side: THREE.DoubleSide, toneMapped: false,
  });
  const underglow = new THREE.Mesh(new THREE.PlaneGeometry(W * 2.1, L * 1.5), underglowMat);
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.y = 0.045;
  underglow.renderOrder = 2;
  group.add(underglow);

  const headPoolMat = new THREE.MeshBasicMaterial({
    map: headlightTexture(), color: 0xfff0c4, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const headPool = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.9, 15), headPoolMat);
  headPool.rotation.x = -Math.PI / 2;
  headPool.position.set(0, 0.05, halfL + 6);
  headPool.renderOrder = 2;
  group.add(headPool);

  /* ---- state ---- */
  let steerVis = 0;
  let boostVis = 0;
  let brakeVis = 0;
  let nightVis = 0;
  let popTimer = 0;
  let popCooldown = 0;
  let popFired = false;
  let wingVis = 0;
  const rand = Math.random;

  function update(dt, state = {}) {
    const speed = Math.abs(state.speed || 0);
    const boost = clamp(state.boost || 0, 0, 1);
    const steer = clamp(state.steer || 0, -1, 1);
    const braking = !!state.brake;
    const drift = clamp(state.drift || 0, 0, 1);

    steerVis = damp(steerVis, steer, 10, dt);
    for (const w of wheels) {
      if (w.front) w.pivot.rotation.y = steerVis * 0.5;
      w.spin.rotation.x += (speed / w.radius) * dt * 0.5;
    }

    boostVis = damp(boostVis, boost, 12, dt);
    brakeVis = damp(brakeVis, braking ? 1 : 0.2, 12, dt);
    m.brake.emissiveIntensity = 0.85 + brakeVis * 2.6;

    const t = performance.now() * 0.001;
    const jetOn = boostVis > 0.02;
    const flick = 0.82 + Math.sin(t * 42) * 0.13 + rand() * 0.09;
    outerMat.opacity = clamp(boostVis * 1.05, 0, 1) * flick;
    coreMat.opacity = clamp(boostVis * 1.1, 0, 1) * (0.78 + rand() * 0.22);
    glowMat.opacity = clamp(boostVis * 1.2, 0, 1) * flick;
    for (let i = 0; i < jets.length; i++) {
      const j = jets[i];
      j.jet.visible = jetOn;
      if (!jetOn) continue;
      const len = (0.7 + boostVis * 1.05) * (0.94 + rand() * 0.12);
      const wOut = 0.82 + boostVis * 0.26 + rand() * 0.06;
      const wCore = 0.42 + boostVis * 0.1;
      j.outerCone.scale.set(wOut, wOut, len);
      j.coreCone.scale.set(wCore, wCore, len * 0.55 * (0.95 + rand() * 0.1));
      j.glow.scale.setScalar(0.62 + boostVis * 0.3 + Math.sin(t * 47 + i * 5) * 0.08);
    }

    if (spec.pops) {
      const top = state.topSpeed || 70;
      const frac = clamp(speed / top, 0, 1.4);
      const atLimit = frac > 0.92;
      const hot = atLimit || braking || drift > 0.3 || boost > 0.35;
      popCooldown = Math.max(0, popCooldown - dt);
      if (hot && popCooldown <= 0) {
        const chance = (atLimit ? 5.5 : 2.0) * dt * (braking ? 2.2 : 1) * (drift > 0.3 ? 1.6 : 1);
        if (rand() < chance) {
          popTimer = 0.09 + rand() * 0.11;
          popCooldown = 0.12 + rand() * 0.34;
          popFired = true;
        }
      }
      popTimer = Math.max(0, popTimer - dt);
      const popOn = popTimer > 0;
      const k = popOn ? popTimer / 0.2 : 0;
      popMat.opacity = popOn ? 0.5 + k * 0.5 : 0;
      for (let i = 0; i < popJets.length; i++) {
        const pj = popJets[i];
        pj.visible = popOn;
        if (!popOn) continue;
        const len = 0.35 + k * 1.15 + rand() * 0.3;
        const w = 0.3 + k * 0.22;
        pj.scale.set(w, w, len);
      }
    }

    if (wing) {
      const target = clamp(speed / (state.topSpeed || 80), 0, 1) * 0.24 + brakeVis * 0.16;
      wingVis = damp(wingVis, target, 5, dt);
      wing.rotation.x = -wingVis;
    }

    const glowBase = nightVis * 0.26 + 0.06;
    underglow.material.opacity = glowBase + boostVis * 0.34 + drift * 0.05;
    underglow.material.color.setHex(spec.accent);
    underglow.scale.setScalar(1 + boostVis * 0.06 + Math.sin(t * 8) * 0.01);
    headPoolMat.opacity = nightVis * (0.5 + boostVis * 0.1);

    const targetRoll = -steerVis * clamp(speed / 55, 0, 1) * 0.05;
    const targetPitch = clamp((state.accel || 0) * 0.006, -0.035, 0.035);
    chassis.rotation.z = damp(chassis.rotation.z, targetRoll, 8, dt);
    chassis.rotation.x = damp(chassis.rotation.x, -targetPitch, 6, dt);
    chassis.position.y = data.stance * 0.02;
  }

  function setNight(v) {
    nightVis = clamp(v, 0, 1);
  }

  function consumePop() {
    const fired = popFired;
    popFired = false;
    return fired;
  }

  function dispose() {
    group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const mat of mats) {
        if (mat.map && mat.map.userData && mat.map.userData.perCar) mat.map.dispose();
        mat.dispose();
      }
    });
    if (group.parent) group.parent.remove(group);
  }

  return {
    group, chassis, wheels, jets, underglow,
    brakeMat: m.brake,
    exhaustPositions: tips,
    spec,
    update, setNight, consumePop, dispose,
    dimensions: { length: L, width: W, wheelRadius: data.wr },
  };
}
