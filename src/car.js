import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { TAU, clamp, damp, lerp } from "./util.js";
import { flameTexture, glowTexture, headlightTexture, numberTexture } from "./textures.js";
import { hexCss } from "./util.js";
import { buildHeroCar } from "./heroes.js";

/* --------------------------------------------------------------------------
   Body templates. Every car is an extruded silhouette + glasshouse +
   wheels + trim, so silhouettes stay distinct without any external meshes.
   -------------------------------------------------------------------------- */

const BODY_STYLES = {
  gt: {
    len: 4.56, wid: 1.96, wb: 2.72, wr: 0.365, ww: 0.29,
    bodyY: 0.86, hoodY: 0.73, noseY: 0.61, tailY: 0.74, deckY: 0.84,
    cabinZ: -0.28, cabinLen: 2.06, cabinH: 0.43, cabinW: 1.6,
    wing: "lip", splitter: 1, stance: 0.02,
  },
  jdm: {
    len: 4.42, wid: 1.9, wb: 2.6, wr: 0.355, ww: 0.3,
    bodyY: 0.81, hoodY: 0.7, noseY: 0.58, tailY: 0.78, deckY: 0.9,
    cabinZ: -0.34, cabinLen: 1.94, cabinH: 0.41, cabinW: 1.57,
    wing: "big", splitter: 1, stance: 0.04,
  },
  muscle: {
    len: 4.84, wid: 2.02, wb: 2.9, wr: 0.38, ww: 0.32,
    bodyY: 0.92, hoodY: 0.86, noseY: 0.79, tailY: 0.9, deckY: 0.96,
    cabinZ: -0.46, cabinLen: 1.98, cabinH: 0.39, cabinW: 1.62,
    wing: "duck", splitter: 0.6, stance: 0,
  },
  hyper: {
    len: 4.66, wid: 2.03, wb: 2.78, wr: 0.37, ww: 0.33,
    bodyY: 0.75, hoodY: 0.6, noseY: 0.49, tailY: 0.71, deckY: 0.8,
    cabinZ: -0.1, cabinLen: 2.12, cabinH: 0.4, cabinW: 1.5,
    wing: "low", splitter: 1, stance: 0.05,
  },
  rally: {
    len: 4.18, wid: 1.88, wb: 2.58, wr: 0.37, ww: 0.3,
    bodyY: 0.93, hoodY: 0.82, noseY: 0.7, tailY: 0.87, deckY: 0.93,
    cabinZ: -0.3, cabinLen: 2.04, cabinH: 0.5, cabinW: 1.6,
    wing: "roof", splitter: 0.85, stance: 0.08,
  },
  compact: {
    len: 3.92, wid: 1.78, wb: 2.45, wr: 0.33, ww: 0.26,
    bodyY: 0.85, hoodY: 0.74, noseY: 0.63, tailY: 0.79, deckY: 0.87,
    cabinZ: -0.2, cabinLen: 1.96, cabinH: 0.49, cabinW: 1.54,
    wing: "small", splitter: 0.7, stance: 0.01,
  },
  ev: {
    len: 4.5, wid: 1.96, wb: 2.8, wr: 0.36, ww: 0.3,
    bodyY: 0.8, hoodY: 0.66, noseY: 0.54, tailY: 0.73, deckY: 0.82,
    cabinZ: -0.12, cabinLen: 2.16, cabinH: 0.42, cabinW: 1.54,
    wing: "lip", splitter: 1, stance: 0.03,
  },
  nine11: {
    len: 4.48, wid: 1.95, wb: 2.46, wr: 0.365, ww: 0.305,
    bodyY: 0.86, hoodY: 0.72, noseY: 0.58, tailY: 0.84, deckY: 0.98,
    cabinZ: -0.2, cabinLen: 2.05, cabinH: 0.44, cabinW: 1.5,
    wing: "swan", splitter: 0.6, stance: 0.03,
    smoothProfile: true, smoothCabin: true, roofRear: 1.1, roofFront: 0.72, haunch: 0.085,
  },
  wedge: {
    len: 4.64, wid: 2.07, wb: 2.7, wr: 0.35, ww: 0.345,
    bodyY: 0.7, hoodY: 0.56, noseY: 0.4, tailY: 0.68, deckY: 0.78,
    cabinZ: 0.15, cabinLen: 1.6, cabinH: 0.32, cabinW: 1.4,
    wing: "low", splitter: 1.2, stance: 0.06,
    smoothProfile: true, smoothCabin: true, roofRear: 0.5, roofFront: 0.62, haunch: 0.06,
  },
  supra: {
    len: 4.52, wid: 1.97, wb: 2.56, wr: 0.355, ww: 0.315,
    bodyY: 0.88, hoodY: 0.74, noseY: 0.6, tailY: 0.84, deckY: 0.96,
    cabinZ: -0.3, cabinLen: 2.0, cabinH: 0.42, cabinW: 1.52,
    wing: "hoop", splitter: 0.9, stance: 0.04,
    smoothProfile: true, smoothCabin: true, roofRear: 0.92, roofFront: 0.78, haunch: 0.07,
  },
};

let tireGeo = null;
let tireMat = null;

/* --------------------------------------------------------------------------
   Lofted shells for the three hero cars: a swept ring of superellipse
   cross-sections. This gives real curvature in plan and profile view instead
   of the flat side extrusion the older roster uses.
   -------------------------------------------------------------------------- */

const LOFT_SHAPES = {
  nine11: {
    round: 0.7,
    bottom: 0.23,
    top: [
      [0, 0.86], [0.05, 0.94], [0.14, 1.0], [0.24, 0.97],
      [0.36, 0.89], [0.5, 0.86], [0.62, 0.84], [0.74, 0.78],
      [0.86, 0.69], [1, 0.58],
    ],
    width: [
      [0, 0.6], [0.06, 0.75], [0.14, 0.94], [0.22, 1.0],
      [0.34, 0.9], [0.5, 0.84], [0.62, 0.88], [0.72, 0.97],
      [0.82, 0.98], [0.92, 0.86], [1, 0.58],
    ],
  },
  wedge: {
    round: 0.58,
    bottom: 0.2,
    top: [
      [0, 0.68], [0.06, 0.75], [0.15, 0.79], [0.26, 0.76],
      [0.38, 0.71], [0.52, 0.68], [0.64, 0.64], [0.76, 0.57],
      [0.88, 0.49], [1, 0.4],
    ],
    width: [
      [0, 0.58], [0.06, 0.76], [0.15, 0.98], [0.24, 1.0],
      [0.36, 0.88], [0.5, 0.8], [0.62, 0.85], [0.74, 0.96],
      [0.84, 0.98], [0.93, 0.86], [1, 0.55],
    ],
  },
  supra: {
    round: 0.74,
    bottom: 0.23,
    top: [
      [0, 0.84], [0.05, 0.91], [0.14, 0.96], [0.25, 0.94],
      [0.38, 0.89], [0.52, 0.87], [0.64, 0.84], [0.76, 0.76],
      [0.88, 0.67], [1, 0.59],
    ],
    width: [
      [0, 0.6], [0.06, 0.76], [0.15, 0.95], [0.24, 1.0],
      [0.36, 0.89], [0.5, 0.84], [0.62, 0.88], [0.74, 0.96],
      [0.84, 0.97], [0.93, 0.85], [1, 0.56],
    ],
  },
};

function curveAt(points, t) {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [t1, v1] = points[i];
    if (t <= t1) {
      const [t0, v0] = points[i - 1];
      const u = (t - t0) / Math.max(0.0001, t1 - t0);
      const k = 0.5 - 0.5 * Math.cos(Math.PI * u);
      return v0 + (v1 - v0) * k;
    }
  }
  return points[points.length - 1][1];
}

function loftWidthAt(shape, t) {
  return curveAt(shape.width, t);
}

function buildLoftHull(S, L, W, shape) {
  const halfL = L / 2;
  const ST = 40;
  const RING = 22;
  const bottom = shape.bottom ?? 0.22;
  const pos = [];
  for (let i = 0; i <= ST; i++) {
    const t = i / ST;
    const z = -halfL + t * L;
    const top = curveAt(shape.top, t);
    const hw = (W / 2) * loftWidthAt(shape, t);
    const mid = (top + bottom) / 2;
    const hh = (top - bottom) / 2;
    for (let j = 0; j < RING; j++) {
      const a = (j / RING) * TAU;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const x = Math.sign(ca) * Math.pow(Math.abs(ca), shape.round ?? 0.7) * hw;
      let y = mid + sa * hh;
      if (sa < -0.5) y = bottom + (y - bottom) * 0.4;
      pos.push(x, y, z);
    }
  }
  const idx = [];
  for (let i = 0; i < ST; i++) {
    for (let j = 0; j < RING; j++) {
      const a = i * RING + j;
      const b = i * RING + ((j + 1) % RING);
      const c = (i + 1) * RING + j;
      const d = (i + 1) * RING + ((j + 1) % RING);
      idx.push(a, b, c, b, d, c);
    }
  }
  for (const [i, flip] of [[0, true], [ST, false]]) {
    const t = i / ST;
    const top = curveAt(shape.top, t);
    const mid = (top + bottom) / 2;
    const z = -halfL + t * L;
    const center = pos.length / 3;
    pos.push(0, mid, z);
    for (let j = 0; j < RING; j++) {
      const a = i * RING + j;
      const b = i * RING + ((j + 1) % RING);
      if (flip) idx.push(center, b, a);
      else idx.push(center, a, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const merged = mergeVertices(geo, 1e-4);
  merged.computeVertexNormals();
  geo.dispose();
  return merged;
}function getTire(radius, width) {
  if (!tireGeo) {
    tireGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, false);
    tireGeo.rotateZ(Math.PI / 2);
    tireMat = new THREE.MeshStandardMaterial({
      color: 0x0b0b0e,
      roughness: 0.9,
      metalness: 0.02,
    });
  }
  return { geo: tireGeo, mat: tireMat };
}

function extrudeSide(points, width, bevel = 0.05) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, width - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 6,
    steps: 1,
  });
  geo.rotateY(-Math.PI / 2);
  geo.translate((width - bevel * 2) / 2, 0, 0);
  return geo;
}

function quad(a, b, c, d) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array([
    a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
    c.x, c.y, c.z, b.x, b.y, b.z, d.x, d.y, d.z,
  ]);
  const uv = new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]);
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

// Catmull-Rom through a 2D polyline, used to soften hand-written silhouettes.
function smoothPolyline(points, perSeg = 5) {
  if (points.length < 3) return points.slice();
  const p = [points[0], ...points, points[points.length - 1]];
  const out = [];
  for (let i = 1; i < p.length - 2; i++) {
    const p0 = p[i - 1];
    const p1 = p[i];
    const p2 = p[i + 1];
    const p3 = p[i + 2];
    for (let j = 0; j < perSeg; j++) {
      const t = j / perSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push([
        0.5 *
          (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
            (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 *
          (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
            (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

function wheelGeometry(radius, width, rimColor, outward = 1) {
  const parts = [];
  const face = width * 0.42 * outward;
  const dish = new THREE.CylinderGeometry(radius * 0.74, radius * 0.74, width * 0.22, 20);
  dish.rotateZ(Math.PI / 2);
  dish.translate(width * 0.18 * outward, 0, 0);
  parts.push(dish);

  const lip = new THREE.CylinderGeometry(radius * 0.81, radius * 0.81, width * 0.1, 24, 1, true);
  lip.rotateZ(Math.PI / 2);
  lip.translate(face, 0, 0);
  parts.push(lip);

  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.BoxGeometry(width * 0.3, radius * 0.68, radius * 0.075);
    spoke.translate(0, radius * 0.36, 0);
    spoke.rotateX((i / 5) * TAU);
    spoke.translate(face, 0, 0);
    parts.push(spoke);
  }
  const hub = new THREE.CylinderGeometry(radius * 0.14, radius * 0.14, width * 0.34, 14);
  hub.rotateZ(Math.PI / 2);
  hub.translate(face + width * 0.02 * outward, 0, 0);
  parts.push(hub);

  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  const base = new THREE.Color(rimColor);
  base.lerp(new THREE.Color(0xdfe6ef), 0.28);
  const mat = new THREE.MeshStandardMaterial({
    color: base,
    metalness: 0.82,
    roughness: 0.28,
    envMapIntensity: 1.6,
  });
  return new THREE.Mesh(merged, mat);
}

/* --------------------------------------------------------------------------
   Public factory
   -------------------------------------------------------------------------- */

export function buildCar(spec, opts = {}) {
  if (spec.style === "nine11" || spec.style === "wedge" || spec.style === "supra") {
    const hero = buildHeroCar(spec, opts);
    if (hero) return hero;
  }
  const style = BODY_STYLES[spec.style] || BODY_STYLES.gt;
  const S = style;
  const loftShape = LOFT_SHAPES[spec.style];
  const detail = opts.detail !== false;
  const group = new THREE.Group();
  group.name = "car:" + spec.id;
  const chassis = new THREE.Group();
  group.add(chassis);

  const L = S.len;
  const halfL = L / 2;
  const W = S.wid;

  const paint = new THREE.MeshPhysicalMaterial({
    color: spec.paint,
    metalness: 0.5,
    roughness: 0.32,
    clearcoat: 1,
    clearcoatRoughness: 0.11,
    envMapIntensity: 1.35,
  });
  const paint2 = new THREE.MeshStandardMaterial({
    color: spec.paint2,
    metalness: 0.45,
    roughness: 0.48,
    envMapIntensity: 1.1,
  });
  const accent = new THREE.MeshStandardMaterial({
    color: spec.accent,
    metalness: 0.4,
    roughness: 0.4,
    emissive: spec.accent,
    emissiveIntensity: 0.12,
    envMapIntensity: 1,
  });
  const trim = new THREE.MeshStandardMaterial({
    color: 0x0d0e12,
    metalness: 0.3,
    roughness: 0.62,
  });
  const carbon = new THREE.MeshStandardMaterial({
    color: 0x17181d,
    metalness: 0.55,
    roughness: 0.35,
    envMapIntensity: 1.1,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x0c1420,
    metalness: 0.15,
    roughness: 0.055,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.9,
    side: THREE.DoubleSide,
  });
  const darkGlass = new THREE.MeshPhysicalMaterial({
    color: 0x0b0a10,
    metalness: 0.2,
    roughness: 0.12,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.4,
    side: THREE.DoubleSide,
  });

  /* ---- hull ---- */
  const bottomY = 0.26;
  const archR = S.wr * 1.18;
  const archH = S.wr * 1.18;
  const wheelZ = S.wb / 2;

  // Upper silhouette, front bumper -> tail.
  let profile = [
    [-halfL + 0.05, 0.3],
    [-halfL, 0.46],
    [-halfL + 0.02, S.tailY],
    [-halfL + 0.5, S.tailY + 0.05],
    [-halfL + 1.15, S.deckY],
    [-L * 0.14, S.bodyY],
    [L * 0.2, S.bodyY - 0.025],
    [L * 0.54, S.hoodY],
    [halfL - 0.24, S.noseY],
    [halfL, S.noseY - 0.045],
    [halfL, 0.33],
    [halfL - 0.3, bottomY],
  ];
  if (S.smoothProfile) profile = smoothPolyline(profile, 6);

  // Bottom edge, front -> rear, with cut-out wheel arches.
  const arch = (zc) => {
    const N = 10;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI;
      profile.push([zc + Math.cos(a) * archR, bottomY + Math.sin(a) * archH]);
    }
  };
  arch(wheelZ);
  profile.push([0, bottomY + 0.005]);
  arch(-wheelZ);
  profile.push([-halfL + 0.35, bottomY]);

  const hullGeo = extrudeSide(profile, W, 0.07);
  // Sculpt the extrusion: taper the nose and tail, pull the shoulder in,
  // crown the hood and add a subtle fender bulge over each wheel.
  {
    const pos = hullGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const t = clamp((z + halfL) / L, 0, 1);
      let sx = 0.935 + 0.065 * Math.sin(Math.PI * t);
      const shoulder = clamp((y - 0.42) / Math.max(0.25, S.bodyY - 0.32), 0, 1);
      sx *= 1 - shoulder * shoulder * (S.smoothProfile ? 0.19 : 0.055);
      const front = Math.exp(-Math.pow((z - wheelZ) / 0.82, 2));
      const rear = Math.exp(-Math.pow((z + wheelZ) / 0.82, 2));
      sx += (front + rear) * clamp((y - 0.2) / 0.55, 0, 1) * 0.045;
      if (S.haunch) {
        sx +=
          Math.exp(-Math.pow((z + wheelZ) / 1.15, 2)) *
          clamp((y - 0.18) / 0.5, 0, 1) *
          S.haunch;
      }
      pos.setX(i, x * sx);
      const crown =
        Math.pow(Math.abs(x) / (W / 2), 2) * 0.055 * clamp((y - 0.5) / 0.25, 0, 1);
      pos.setY(i, y - crown);
    }
    hullGeo.computeVertexNormals();
  }
  let hull;
  if (loftShape) {
    hullGeo.dispose();
    hull = new THREE.Mesh(buildLoftHull(S, L, W, loftShape), paint);
  } else {
    hull = new THREE.Mesh(hullGeo, paint);
  }
  hull.castShadow = true;
  hull.receiveShadow = true;
  chassis.add(hull);

  // Dark wheel wells so you never see paint through an arch.
  if (!loftShape) {
    for (const zc of [wheelZ, -wheelZ]) {
      const well = new THREE.Mesh(
        new THREE.BoxGeometry(W * 0.64, archH * 1.15, archR * 2.05),
        new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 1, metalness: 0 })
      );
      well.position.set(0, bottomY + archH * 0.5, zc);
      chassis.add(well);
    }
  }

  // Painted lip tracing each arch opening.
  for (const side of [-1, 1]) {
    for (const zc of [wheelZ, -wheelZ]) {
      const archW = loftShape
        ? (W / 2) * loftWidthAt(loftShape, clamp((zc + halfL) / L, 0, 1))
        : W / 2;
      const pts = [];
      for (let i = 0; i <= 18; i++) {
        const a = (i / 18) * Math.PI;
        pts.push(
          new THREE.Vector3(
            side * (archW + 0.012),
            bottomY + Math.sin(a) * (archH + 0.012),
            zc + Math.cos(a) * (archR + 0.012)
          )
        );
      }
      if (!loftShape) {
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.028, 5, false),
          carbon
        );
        tube.castShadow = false;
        chassis.add(tube);
      }

      if (loftShape) {
        const R = archR + 0.005;
        const depth = 0.1;
        const linerMat = new THREE.MeshStandardMaterial({
          color: 0x0f0f13,
          roughness: 1,
          metalness: 0,
          side: THREE.DoubleSide,
        });
        const liner = new THREE.Mesh(
          new THREE.CylinderGeometry(R, R, 0.38, 22, 1, true, 0, Math.PI),
          linerMat
        );
        liner.rotation.z = Math.PI / 2;
        liner.position.set(side * (archW - 0.17), S.wr, zc);
        chassis.add(liner);

        const band = new THREE.Mesh(
          new THREE.CylinderGeometry(R, R, depth, 22, 1, true, 0, Math.PI),
          paint
        );
        band.rotation.z = Math.PI / 2;
        band.position.set(side * (archW + depth * 0.5), S.wr, zc);
        band.castShadow = true;
        chassis.add(band);

        const lip = new THREE.Mesh(
          new THREE.RingGeometry(R - 0.005, R + 0.035, 22, 1, 0, Math.PI),
          paint
        );
        lip.rotation.y = (side * Math.PI) / 2;
        lip.position.set(side * (archW + depth), S.wr, zc);
        chassis.add(lip);
      }
    }
  }

  /* ---- cabin + glass ---- */
  const cabinFront = S.cabinZ + S.cabinLen / 2;
  const cabinRear = S.cabinZ - S.cabinLen / 2;
  const roofY = S.bodyY + S.cabinH;
  if (S.smoothCabin) {
    const roofRear = S.roofRear ?? 1.0;
    const roofFront = S.roofFront ?? 0.8;
    const smoothProfile = [
      [cabinRear, S.bodyY - 0.02],
      [cabinRear + 0.14, S.bodyY + S.cabinH * 0.26],
      [cabinRear + roofRear * 0.55, S.bodyY + S.cabinH * 0.8],
      [cabinRear + roofRear, roofY],
      [cabinFront - roofFront, roofY],
      [cabinFront - roofFront * 0.45, S.bodyY + S.cabinH * 0.72],
      [cabinFront - 0.1, S.bodyY + S.cabinH * 0.2],
      [cabinFront, S.bodyY - 0.03],
    ];
    const cabin = new THREE.Mesh(extrudeSide(smoothProfile, S.cabinW, 0.055), paint);
    cabin.castShadow = true;
    cabin.receiveShadow = true;
    chassis.add(cabin);

    const winShape = new THREE.Shape();
    winShape.moveTo(cabinRear + 0.2, S.bodyY + 0.09);
    winShape.lineTo(cabinRear + roofRear * 0.6, roofY - 0.1);
    winShape.lineTo(cabinFront - roofFront * 0.6, roofY - 0.1);
    winShape.lineTo(cabinFront - 0.22, S.bodyY + 0.09);
    winShape.closePath();
    const winGeo = new THREE.ShapeGeometry(winShape);
    for (const side of [-1, 1]) {
      const win = new THREE.Mesh(winGeo, glass);
      win.rotation.y = -Math.PI / 2;
      win.position.x = side * (S.cabinW / 2 + 0.012);
      chassis.add(win);
      const bPillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.022, roofY - S.bodyY - 0.14, 0.05),
        carbon
      );
      bPillar.position.set(
        side * (S.cabinW / 2 + 0.026),
        (S.bodyY + roofY) / 2,
        S.cabinZ - 0.02
      );
      chassis.add(bPillar);
    }

    // Shallow cap rounds the roof across the width without ballooning it.
    const flatLen = Math.max(0.2, cabinFront - roofFront - (cabinRear + roofRear));
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(1, 28, 10, 0, TAU, 0, Math.PI / 2),
      paint
    );
    cap.scale.set(S.cabinW * 0.5, 0.045, flatLen * 0.5 + 0.12);
    cap.position.set(0, roofY - 0.02, (cabinRear + roofRear + cabinFront - roofFront) / 2);
    chassis.add(cap);

    const wsA = new THREE.Vector3(-S.cabinW * 0.37, S.bodyY + 0.03, cabinFront - 0.02);
    const wsB = new THREE.Vector3(S.cabinW * 0.37, S.bodyY + 0.03, cabinFront - 0.02);
    const wsC = new THREE.Vector3(S.cabinW * 0.34, roofY - 0.02, cabinFront - roofFront);
    const wsD = new THREE.Vector3(-S.cabinW * 0.34, roofY - 0.02, cabinFront - roofFront);
    chassis.add(new THREE.Mesh(quad(wsA, wsB, wsC, wsD), glass));

    const rwA = new THREE.Vector3(S.cabinW * 0.35, roofY - 0.02, cabinRear + roofRear);
    const rwB = new THREE.Vector3(-S.cabinW * 0.35, roofY - 0.02, cabinRear + roofRear);
    const rwC = new THREE.Vector3(-S.cabinW * 0.37, S.bodyY + 0.03, cabinRear + 0.02);
    const rwD = new THREE.Vector3(S.cabinW * 0.37, S.bodyY + 0.03, cabinRear + 0.02);
    chassis.add(new THREE.Mesh(quad(rwA, rwB, rwC, rwD), glass));
  } else {
  const cabinProfile = [
    [cabinRear, S.bodyY - 0.02],
    [cabinRear + 0.3, roofY],
    [cabinFront - 0.52, roofY],
    [cabinFront, S.bodyY - 0.03],
  ];
  const cabin = new THREE.Mesh(extrudeSide(cabinProfile, S.cabinW, 0.03), paint);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  chassis.add(cabin);

  // Side glass, inset so the body colour forms the pillars.
  const sideWinShape = new THREE.Shape();
  sideWinShape.moveTo(cabinRear + 0.16, S.bodyY + 0.075);
  sideWinShape.lineTo(cabinRear + 0.38, roofY - 0.085);
  sideWinShape.lineTo(cabinFront - 0.56, roofY - 0.085);
  sideWinShape.lineTo(cabinFront - 0.14, S.bodyY + 0.075);
  sideWinShape.closePath();
  const sideWinGeo = new THREE.ShapeGeometry(sideWinShape);
  for (const side of [-1, 1]) {
    const win = new THREE.Mesh(sideWinGeo, glass);
    win.rotation.y = -Math.PI / 2;
    win.position.x = side * (S.cabinW / 2 + 0.012);
    chassis.add(win);

    const bPillar = new THREE.Mesh(
      new THREE.BoxGeometry(0.024, roofY - S.bodyY - 0.16, 0.055),
      carbon
    );
    bPillar.position.set(
      side * (S.cabinW / 2 + 0.024),
      (S.bodyY + roofY) / 2 - 0.005,
      S.cabinZ - 0.04
    );
    chassis.add(bPillar);

    const waist = new THREE.Mesh(
      new THREE.BoxGeometry(0.016, 0.03, cabinFront - cabinRear - 0.18),
      carbon
    );
    waist.position.set(side * (S.cabinW / 2 + 0.01), S.bodyY + 0.018, S.cabinZ + 0.02);
    chassis.add(waist);
  }

  // Windshield and rear glass laid onto the sloped faces.
  const wsA = new THREE.Vector3(-S.cabinW * 0.38, S.bodyY + 0.03, cabinFront - 0.02);
  const wsB = new THREE.Vector3(S.cabinW * 0.38, S.bodyY + 0.03, cabinFront - 0.02);
  const wsC = new THREE.Vector3(S.cabinW * 0.35, roofY - 0.03, cabinFront - 0.52);
  const wsD = new THREE.Vector3(-S.cabinW * 0.35, roofY - 0.03, cabinFront - 0.52);
  chassis.add(new THREE.Mesh(quad(wsA, wsB, wsC, wsD), glass));

  const rwA = new THREE.Vector3(S.cabinW * 0.36, roofY - 0.03, cabinRear + 0.3);
  const rwB = new THREE.Vector3(-S.cabinW * 0.36, roofY - 0.03, cabinRear + 0.3);
  const rwC = new THREE.Vector3(-S.cabinW * 0.38, S.bodyY + 0.03, cabinRear + 0.03);
  const rwD = new THREE.Vector3(S.cabinW * 0.38, S.bodyY + 0.03, cabinRear + 0.03);
  chassis.add(new THREE.Mesh(quad(rwA, rwB, rwC, rwD), glass));
  }

  /* ---- lower trim ---- */
  const skirtL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.13, L * 0.42), carbon);
  skirtL.position.set(-W / 2 + 0.02, 0.32, 0);
  chassis.add(skirtL);
  const skirtR = skirtL.clone();
  skirtR.position.x = W / 2 - 0.02;
  chassis.add(skirtR);

  if (S.splitter > 0) {
    const splitter = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.97, 0.055, 0.52 * S.splitter),
      carbon
    );
    splitter.position.set(0, 0.27, halfL - 0.1);
    splitter.castShadow = true;
    chassis.add(splitter);
  }
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.16, 0.44), carbon);
  diffuser.position.set(0, 0.32, -halfL + 0.08);
  chassis.add(diffuser);

  /* ---- aero ---- */
  const wing = new THREE.Group();
  const wingZ = -halfL + 0.14;
  if (S.wing === "lip" || S.wing === "small" || S.wing === "low") {
    const lipDepth = S.wing === "low" ? 0.4 : 0.3;
    const lip = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.92, 0.055, lipDepth),
      S.wing === "low" ? carbon : accent
    );
    lip.position.set(0, S.tailY + 0.08, wingZ);
    lip.rotation.x = -0.1;
    lip.castShadow = true;
    wing.add(lip);
    if (S.wing === "low") {
      for (const side of [-1, 1]) {
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.2, 0.48), accent);
        plate.position.set(side * W * 0.44, S.tailY + 0.16, wingZ);
        wing.add(plate);
      }
    }
  } else if (S.wing === "big") {
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.42, 0.14), carbon);
      strut.position.set(side * W * 0.3, S.tailY + 0.22, wingZ + 0.02);
      strut.rotation.x = 0.16;
      wing.add(strut);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.54), accent);
      plate.position.set(side * W * 0.44, S.tailY + 0.43, wingZ - 0.02);
      wing.add(plate);
    }
    const plane = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.07, 0.46), carbon);
    plane.position.set(0, S.tailY + 0.48, wingZ - 0.02);
    plane.rotation.x = -0.13;
    plane.castShadow = true;
    wing.add(plane);
  } else if (S.wing === "duck") {
    const duck = new THREE.Mesh(new THREE.BoxGeometry(W * 0.88, 0.16, 0.36), paint2);
    duck.position.set(0, S.tailY + 0.1, wingZ - 0.02);
    duck.rotation.x = 0.34;
    duck.castShadow = true;
    wing.add(duck);
  } else if (S.wing === "roof") {
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.11, 0.55), paint2);
    scoop.position.set(0, roofY + 0.06, S.cabinZ + 0.42);
    wing.add(scoop);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.08, 0.24), accent);
    lip.position.set(0, S.tailY + 0.13, wingZ);
    lip.rotation.x = 0.2;
    wing.add(lip);
  } else if (S.wing === "hoop") {
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.46, 0.12), carbon);
      strut.position.set(side * W * 0.28, S.tailY + 0.24, wingZ + 0.04);
      strut.rotation.x = 0.18;
      wing.add(strut);
    }
    const plane = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.06, 0.44), paint2);
    plane.position.set(0, S.tailY + 0.48, wingZ + 0.02);
    plane.rotation.x = -0.1;
    plane.castShadow = true;
    wing.add(plane);
    for (const side of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.52), accent);
      cap.position.set(side * W * 0.46, S.tailY + 0.5, wingZ + 0.01);
      wing.add(cap);
    }
  } else if (S.wing === "swan") {
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.52, 0.22), carbon);
      strut.position.set(side * W * 0.3, S.tailY + 0.3, wingZ + 0.2);
      strut.rotation.x = 0.42;
      wing.add(strut);
    }
    const plane = new THREE.Mesh(new THREE.BoxGeometry(W * 0.98, 0.075, 0.54), carbon);
    plane.position.set(0, S.tailY + 0.6, wingZ - 0.03);
    plane.rotation.x = -0.16;
    plane.castShadow = true;
    wing.add(plane);
    for (const side of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.26, 0.6), paint2);
      cap.position.set(side * W * 0.5, S.tailY + 0.62, wingZ - 0.03);
      wing.add(cap);
    }
  }
  chassis.add(wing);

  // side accent pinstripes
  for (const side of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.045, L * 0.56), accent);
    stripe.position.set(side * (W / 2 + 0.02), 0.52, 0.15);
    chassis.add(stripe);
  }

  // hood stripes
  if (spec.stripe === "twin" || spec.stripe === "blade" || spec.stripe === "hood") {
    const z0 = -L * 0.1;
    const z1 = halfL - 0.32;
    const y0 = S.bodyY + 0.005;
    const y1 = S.noseY + 0.012;
    const angle = Math.atan2(y0 - y1, z1 - z0);
    const count = spec.stripe === "twin" ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const ox = count === 1 ? 0 : (i === 0 ? -0.2 : 0.2);
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.145, 0.014, z1 - z0),
        spec.stripe === "blade" ? accent : paint2
      );
      stripe.position.set(ox, (y0 + y1) / 2 + 0.01, (z0 + z1) / 2);
      stripe.rotation.x = angle;
      chassis.add(stripe);
    }
  }
  if (spec.stripe === "twin" || spec.stripe === "blade") {
    const roofStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.014, cabinFront - cabinRear - 0.76),
      accent
    );
    roofStripe.position.set(0, roofY + 0.032, S.cabinZ + 0.08);
    chassis.add(roofStripe);
  }

  /* ---- mirrors ---- */
  if (detail) {
    for (const side of [-1, 1]) {
      const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.024, 0.045), carbon);
      stalk.position.set(side * (W * 0.46 + 0.02), S.bodyY + 0.08, cabinFront - 0.14);
      chassis.add(stalk);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.07, 0.17), paint);
      cap.position.set(side * (W * 0.46 + 0.075), S.bodyY + 0.1, cabinFront - 0.16);
      cap.rotation.y = side * 0.12;
      cap.castShadow = true;
      chassis.add(cap);
    }
  }

  /* ---- front fascia ---- */
  const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.34, 0.13, 0.05), trim);
  grille.position.set(0, S.noseY - 0.14, halfL - 0.025);
  grille.rotation.x = -0.14;
  chassis.add(grille);
  const intake = new THREE.Mesh(new THREE.BoxGeometry(W * 0.58, 0.075, 0.055), carbon);
  intake.position.set(0, 0.37, halfL - 0.06);
  chassis.add(intake);

  /* ---- hero front ends ---- */
  if (spec.style === "nine11") {
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.22, 0.16), paint2);
    bumper.position.set(0, 0.43, halfL - 0.05);
    chassis.add(bumper);
    const center = new THREE.Mesh(new THREE.BoxGeometry(W * 0.4, 0.13, 0.05), trim);
    center.position.set(0, 0.43, halfL + 0.035);
    chassis.add(center);
    for (const side of [-1, 1]) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(W * 0.17, 0.1, 0.05), trim);
      vent.position.set(side * W * 0.33, 0.45, halfL + 0.025);
      chassis.add(vent);
      const canard = new THREE.Mesh(new THREE.BoxGeometry(W * 0.2, 0.02, 0.16), carbon);
      canard.position.set(side * W * 0.34, 0.3, halfL - 0.1);
      canard.rotation.z = side * 0.12;
      chassis.add(canard);
    }
  } else if (spec.style === "supra") {
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(W * 0.5, 0.16, 0.06), trim);
    mouth.position.set(0, 0.45, halfL + 0.025);
    chassis.add(mouth);
    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(W * 0.12, 0.06, 0.07), trim);
      pod.position.set(side * W * 0.38, 0.52, halfL - 0.01);
      chassis.add(pod);
    }
  } else if (spec.style === "wedge") {
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(W * 0.96, 0.04, 0.62), carbon);
    splitter.position.set(0, 0.24, halfL - 0.16);
    chassis.add(splitter);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(W * 0.58, 0.1, 0.22), paint2);
    nose.position.set(0, 0.36, halfL - 0.02);
    chassis.add(nose);
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.3), carbon);
      fin.position.set(side * W * 0.44, 0.3, halfL - 0.2);
      chassis.add(fin);
    }
  }
  for (const side of [-1, 1]) {
    const drl = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.2, 0.016, 0.02),
      new THREE.MeshBasicMaterial({ color: spec.accent })
    );
    drl.position.set(side * W * 0.3, S.noseY - 0.095, halfL + 0.002);
    drl.rotation.x = -0.14;
    chassis.add(drl);
  }
  if (detail && (spec.style === "hyper" || spec.style === "gt" || spec.style === "wedge" || spec.style === "nine11")) {
    for (const side of [-1, 1]) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.012, 0.3), carbon);
      vent.position.set(side * 0.52, S.hoodY + 0.006, halfL - 0.92);
      vent.rotation.x = Math.atan2(S.bodyY - S.hoodY, halfL - L * 0.2);
      chassis.add(vent);
    }
  }

  /* ---- lights ---- */
  const headMat = new THREE.MeshStandardMaterial({
    color: 0x090a0c,
    emissive: 0xfff1cf,
    emissiveIntensity: 2.6,
    roughness: 0.2,
    metalness: 0.1,
  });
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xf2f7ff });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0x2a1204,
    emissive: 0xff8a1e,
    emissiveIntensity: 1.3,
    roughness: 0.3,
  });
  if (spec.style === "nine11") {
    for (const side of [-1, 1]) {
      const housing = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), trim);
      housing.scale.set(1.15, 0.8, 0.5);
      housing.position.set(side * W * 0.34, S.hoodY + 0.02, halfL - 0.01);
      chassis.add(housing);
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 12), headMat);
      lens.scale.set(1.25, 0.75, 0.45);
      lens.position.set(side * W * 0.34, S.hoodY + 0.02, halfL + 0.035);
      chassis.add(lens);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.011, 6, 20), ledMat);
      ring.position.set(side * W * 0.34, S.hoodY + 0.02, halfL + 0.075);
      chassis.add(ring);
    }
  } else if (spec.style === "supra") {
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(new THREE.BoxGeometry(W * 0.2, 0.07, 0.055), headMat);
      lens.position.set(side * W * 0.3, S.noseY - 0.02, halfL + 0.005);
      lens.rotation.x = -0.18;
      chassis.add(lens);
      const ind = new THREE.Mesh(new THREE.BoxGeometry(W * 0.07, 0.035, 0.045), amberMat);
      ind.position.set(side * W * 0.41, S.noseY - 0.05, halfL - 0.01);
      chassis.add(ind);
    }
  } else if (spec.style === "wedge") {
    for (const side of [-1, 1]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(W * 0.19, 0.025, 0.04), ledMat);
      bar.position.set(side * W * 0.3, S.noseY + 0.01, halfL + 0.01);
      bar.rotation.z = side * 0.32;
      chassis.add(bar);
      const bar2 = new THREE.Mesh(new THREE.BoxGeometry(W * 0.12, 0.02, 0.035), accent);
      bar2.position.set(side * W * 0.35, S.noseY - 0.05, halfL + 0.005);
      bar2.rotation.z = -side * 0.42;
      chassis.add(bar2);
    }
  } else {
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(new THREE.BoxGeometry(W * 0.22, 0.1, 0.06), headMat);
      lens.position.set(side * W * 0.3, S.noseY - 0.04, halfL - 0.035);
      lens.rotation.x = -0.2;
      chassis.add(lens);
    }
  }
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x090606,
    emissive: 0xff1a12,
    emissiveIntensity: 1.5,
    roughness: 0.3,
    metalness: 0.1,
  });
  const tail = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.085, 0.055), brakeMat);
  tail.position.set(0, S.tailY - 0.11, -halfL + 0.01);
  chassis.add(tail);
  for (const side of [-1, 1]) {
    const reverse = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.1, 0.05, 0.04),
      new THREE.MeshStandardMaterial({
        color: 0x0a0a0c,
        emissive: 0xdff6ff,
        emissiveIntensity: 1.1,
        roughness: 0.3,
      })
    );
    reverse.position.set(side * W * 0.36, S.tailY - 0.2, -halfL + 0.02);
    chassis.add(reverse);
  }

  /* ---- number plates ---- */
  if (detail) {
    const tex = numberTexture(spec.number, hexCss(spec.accent));
    const plateMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (const side of [-1, 1]) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.54), plateMat);
      plate.position.set(side * (W / 2 + 0.024), S.bodyY - 0.24, 0.05);
      plate.rotation.y = side * (Math.PI / 2);
      chassis.add(plate);
    }
  }

  /* ---- exhausts ---- */
  const exhaustPositions = [];
  const exhaustTipPositions = [];
  const exhaustMat = new THREE.MeshStandardMaterial({
    color: 0x8b929c,
    metalness: 0.98,
    roughness: 0.24,
    emissive: 0xff4a00,
    emissiveIntensity: 0,
  });
  const exhaustGeo = new THREE.CylinderGeometry(0.07, 0.082, 0.24, 12, 1, true);
  exhaustGeo.rotateX(Math.PI / 2);
  const tipXs =
    (spec.exhaustTips || 2) >= 4 ? [-0.5, -0.34, 0.34, 0.5] : [-0.42, 0.42];
  for (const tx of tipXs) {
    const ex = new THREE.Mesh(exhaustGeo, exhaustMat);
    ex.position.set(tx, 0.35, -halfL + 0.06);
    chassis.add(ex);
    exhaustTipPositions.push(new THREE.Vector3(tx, 0.35, -halfL - 0.04));
  }
  exhaustPositions.push(exhaustTipPositions[0], exhaustTipPositions[exhaustTipPositions.length - 1]);

  /* ---- hero-car signatures ---- */
  if (spec.style === "nine11") {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(W * 0.66, 0.055, 0.05), brakeMat);
    bar.position.set(0, S.tailY - 0.07, -halfL + 0.05);
    chassis.add(bar);
    for (let i = 0; i < 5; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(W * 0.34, 0.018, 0.07), carbon);
      slat.position.set(0, S.deckY - 0.03 - i * 0.008, -halfL + 0.7 + i * 0.14);
      chassis.add(slat);
    }
    for (const side of [-1, 1]) {
      const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.19, 0.42), trim);
      scoop.position.set(side * W * 0.47, S.bodyY - 0.2, -wheelZ * 0.45);
      scoop.rotation.y = side * 0.06;
      chassis.add(scoop);
    }
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(W * 0.56, 0.15, 0.08), trim);
    mouth.position.set(0, 0.44, halfL - 0.03);
    chassis.add(mouth);
    for (const side of [-1, 1]) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(W * 0.15, 0.1, 0.08), trim);
      vent.position.set(side * W * 0.31, 0.46, halfL - 0.04);
      chassis.add(vent);
    }
  } else if (spec.style === "supra") {
    for (const side of [-1, 1]) {
      for (const dx of [0.17, 0.34]) {
        const tl = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 14), brakeMat);
        tl.rotation.x = Math.PI / 2;
        tl.position.set(side * W * dx, S.tailY - 0.14, -halfL + 0.04);
        chassis.add(tl);
      }
    }
    const cannon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.105, 0.115, 0.26, 14, 1, true),
      exhaustMat
    );
    cannon.rotation.x = Math.PI / 2;
    cannon.position.set(-0.52, 0.31, -halfL + 0.04);
    chassis.add(cannon);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.08, 0.16), carbon);
    lip.position.set(0, 0.34, halfL - 0.06);
    chassis.add(lip);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.44, 0.14, 0.06), trim);
    grille.position.set(0, 0.46, halfL - 0.02);
    chassis.add(grille);
  } else if (spec.style === "wedge") {
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0x2a0505,
      emissive: 0xff2018,
      emissiveIntensity: 2.3,
      roughness: 0.35,
    });
    for (const side of [-1, 1]) {
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.035, 0.04), tailMat);
      a.position.set(side * W * 0.26, S.tailY - 0.1, -halfL + 0.04);
      a.rotation.z = side * 0.4;
      chassis.add(a);
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.04), tailMat);
      b.position.set(side * W * 0.33, S.tailY - 0.17, -halfL + 0.04);
      b.rotation.z = -side * 0.5;
      chassis.add(b);
      const nose = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.025, 0.04), tailMat);
      nose.position.set(side * W * 0.3, 0.46, halfL - 0.02);
      nose.rotation.z = side * 0.35;
      chassis.add(nose);
    }
    for (let i = 0; i < 5; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.02, 0.09), carbon);
      slat.position.set(0, S.deckY - 0.03 - i * 0.008, -halfL + 0.85 + i * 0.16);
      chassis.add(slat);
    }
  }

  /* ---- wheels ---- */
  const wheels = [];
  const wheelX = W / 2 - S.ww * 0.36;
  const rotorGeo = new THREE.CylinderGeometry(S.wr * 0.6, S.wr * 0.6, 0.028, 18);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0x777d86,
    metalness: 0.95,
    roughness: 0.42,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: spec.accent,
    metalness: 0.35,
    roughness: 0.4,
    emissive: spec.accent,
    emissiveIntensity: 0.15,
  });
  for (const side of [-1, 1]) {
    for (const front of [true, false]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * wheelX, S.wr, front ? wheelZ : -wheelZ);
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(getTire().geo, tireMat);
      tire.scale.set(S.ww, S.wr, S.wr);
      tire.castShadow = true;
      spin.add(tire);
      const rim = wheelGeometry(S.wr, S.ww, spec.rim, side);
      rim.castShadow = true;
      spin.add(rim);
      const rotor = new THREE.Mesh(rotorGeo, rotorMat);
      rotor.position.x = side * S.ww * 0.24;
      spin.add(rotor);
      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.1), caliperMat);
      caliper.position.set(side * S.ww * 0.3, S.wr * 0.36, 0);
      pivot.add(caliper);
      pivot.add(spin);
      group.add(pivot);
      wheels.push({ pivot, spin, front, radius: S.wr });
    }
  }

  /* ---- nitro jets + underglow ---- */
  const flameTex = flameTexture();

  // A jet is a compact cone of flame with a white-hot inner cone and a soft
  // nozzle glow. From the chase camera it reads as a rocket flame, not a sail.
  const coneGeo = new THREE.ConeGeometry(0.26, 1, 14, 1, true);
  coneGeo.rotateX(-Math.PI / 2);
  coneGeo.translate(0, 0, -0.5);

  function jetMat(color) {
    return new THREE.MeshBasicMaterial({
      map: flameTex,
      color,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
  }
  const outerMat = jetMat(0x76e4ff);
  const coreMat = jetMat(0xffffff);
  const glowMat = new THREE.SpriteMaterial({
    map: glowTexture(),
    color: 0xbdf6ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const jets = [];
  for (let i = 0; i < 2; i++) {
    const base = exhaustPositions[i] || exhaustPositions[0];
    const jet = new THREE.Group();
    jet.position.copy(base).z -= 0.02;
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

  /* ---- exhaust pop flames (the loud cars) ---- */
  const popMat = new THREE.MeshBasicMaterial({
    map: flameTex,
    color: 0xffa23c,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const popJets = [];
  if (spec.pops) {
    for (const base of exhaustTipPositions) {
      const cone = new THREE.Mesh(coneGeo, popMat);
      cone.position.copy(base);
      cone.visible = false;
      cone.frustumCulled = false;
      group.add(cone);
      popJets.push(cone);
    }
  }

  const underglowMat = new THREE.MeshBasicMaterial({
    map: glowTexture(),
    color: spec.accent,
    transparent: true,
    opacity: 0.1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const underglow = new THREE.Mesh(new THREE.PlaneGeometry(W * 2.1, L * 1.5), underglowMat);
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.y = 0.045;
  underglow.renderOrder = 2;
  group.add(underglow);

  const headPoolMat = new THREE.MeshBasicMaterial({
    map: headlightTexture(),
    color: 0xfff0c4,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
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
    brakeVis = damp(brakeVis, braking ? 1 : 0.25, 12, dt);
    brakeMat.emissiveIntensity = 1.1 + brakeVis * 3.4;
    tail.material.emissiveIntensity = brakeMat.emissiveIntensity;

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
      const atLimit = frac > 0.93;
      const hot = atLimit || braking || drift > 0.3 || boost > 0.35;
      popCooldown = Math.max(0, popCooldown - dt);
      if (hot && popCooldown <= 0) {
        const chance =
          (atLimit ? 5.5 : 2.0) * dt * (braking ? 2.2 : 1) * (drift > 0.3 ? 1.6 : 1);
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
      exhaustMat.emissiveIntensity = hot ? 0.35 + Math.sin(t * 31) * 0.18 : 0;
    }

    const glowBase = nightVis * 0.26 + 0.06;
    underglow.material.opacity = glowBase + boostVis * 0.34 + drift * 0.05;
    underglow.material.color.setHex(spec.accent);
    underglow.scale.setScalar(1 + boostVis * 0.06 + Math.sin(t * 8) * 0.01);

    headPoolMat.opacity = nightVis * (0.5 + boostVis * 0.1);

    // body lean: roll into corners, squat under acceleration
    const targetRoll = -steerVis * clamp(speed / 55, 0, 1) * 0.05;
    const targetPitch = clamp((state.accel || 0) * 0.006, -0.035, 0.035);
    chassis.rotation.z = damp(chassis.rotation.z, targetRoll, 8, dt);
    chassis.rotation.x = damp(chassis.rotation.x, -targetPitch, 6, dt);
    chassis.position.y = S.stance * 0.02;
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
      if (o.geometry && o.geometry !== tireGeo) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        if (m === tireMat) continue;
        if (m !== paint && m !== paint2 && m !== accent && m !== trim && m !== carbon && m !== glass) {
          if (m.map && m.map.userData && m.map.userData.perCar) m.map.dispose();
        }
        if (m !== tireMat) m.dispose();
      }
    });
    if (group.parent) group.parent.remove(group);
  }

  return {
    group,
    chassis,
    wheels,
    jets,
    underglow,
    brakeMat,
    exhaustPositions,
    spec,
    update,
    setNight,
    consumePop,
    dispose,
    dimensions: { length: L, width: W, wheelRadius: S.wr },
  };
}

export function carUiColor(spec) {
  return hexCss(spec.paint);
}
