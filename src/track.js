import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  TAU,
  clamp,
  mulberry32,
  mod,
  sampleTrack2D,
  makeCanvas,
} from "./util.js";
import { getTheme } from "./data.js";
import {
  roadTexture,
  groundTexture,
  crowdTexture,
  windowsTexture,
  bannerTexture,
  checkerTexture,
  chevronTexture,
  glowTexture,
} from "./textures.js";
import { buildRidges, buildPeaks } from "./environment.js";

/* --------------------------------------------------------------------------
   small helpers
   -------------------------------------------------------------------------- */

function cloneTex(tex, rx = 1, ry = 1) {
  const t = tex.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = tex.colorSpace;
  t.needsUpdate = true;
  t.userData.perTrack = true;
  return t;
}

function quadGeometry(center, tangent, normal, width, length, y) {
  const hw = width / 2;
  const hl = length / 2;
  const tx = tangent.x,
    tz = tangent.z;
  const nx = normal.x,
    nz = normal.z;
  const p = [
    [center.x - nx * hw - tx * hl, y, center.z - nz * hw - tz * hl],
    [center.x + nx * hw - tx * hl, y, center.z + nz * hw - tz * hl],
    [center.x - nx * hw + tx * hl, y, center.z - nz * hw + tz * hl],
    [center.x + nx * hw + tx * hl, y, center.z + nz * hw + tz * hl],
  ];
  const pos = [];
  const uv = [];
  const idx = [0, 1, 2, 2, 1, 3];
  for (const v of p) pos.push(v[0], v[1], v[2]);
  uv.push(0, 0, 1, 0, 0, 1, 1, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function mergeColored(parts, material) {
  const geos = [];
  const tmp = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  for (const part of parts) {
    const g = part.geo.clone();
    e.set(part.rot?.[0] || 0, part.rot?.[1] || 0, part.rot?.[2] || 0);
    q.setFromEuler(e);
    v.set(part.pos?.[0] || 0, part.pos?.[1] || 0, part.pos?.[2] || 0);
    tmp.compose(v, q, new THREE.Vector3(...(part.scale || [1, 1, 1])));
    g.applyMatrix4(tmp);
    c.set(part.color ?? 0xffffff);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  return new THREE.Mesh(merged, material);
}

function addInstanceColor(mesh, rng, amount = 0.1, tint = 0xffffff) {
  const base = new THREE.Color(tint);
  const c = new THREE.Color();
  for (let i = 0; i < mesh.count; i++) {
    c.copy(base).multiplyScalar(1 - amount + rng() * amount * 2);
    mesh.setColorAt(i, c);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/* --------------------------------------------------------------------------
   track build
   -------------------------------------------------------------------------- */

export function buildTrack(def) {
  const theme = getTheme(def);
  const group = new THREE.Group();
  group.name = "track:" + def.id;

  const ctrl = def.points.map(([x, z]) => new THREE.Vector3(x * def.scale, 0, z * def.scale));
  const curve = new THREE.CatmullRomCurve3(ctrl, true, "catmullrom", 0.5);
  const length = curve.getLength();
  const N = clamp(Math.round(length / 2.0), 320, 1500);
  const raw = curve.getSpacedPoints(N);
  const pts = raw.slice(0, N).map((p) => new THREE.Vector3(p.x, 0, p.z));
  const segLen = length / N;

  const tangents = [];
  const normals = [];
  const curv = [];
  for (let i = 0; i < N; i++) {
    const a = pts[mod(i - 1, N)];
    const b = pts[mod(i + 1, N)];
    const t = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
    tangents.push(t);
    normals.push(new THREE.Vector3(-t.z, 0, t.x));
  }
  for (let i = 0; i < N; i++) {
    const t0 = tangents[mod(i - 3, N)];
    const t1 = tangents[mod(i + 3, N)];
    const cross = t0.x * t1.z - t0.z * t1.x;
    const dot = clamp(t0.x * t1.x + t0.z * t1.z, -1, 1);
    curv.push(Math.atan2(cross, dot) / (segLen * 6));
  }
  // smooth curvature for AI
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < N; i++) {
      curv[i] =
        (curv[mod(i - 1, N)] + curv[i] * 2 + curv[(i + 1) % N]) / 4;
    }
  }

  const half = def.width / 2;
  const runoff = def.runoff;
  const barrierOff = half + runoff - 0.5;
  const groundRadius = Math.max(1000, Math.max(...pts.map((p) => Math.hypot(p.x, p.z))) * 1.7);
  const rng = mulberry32(
    1000 + def.id.split("").reduce((a, c) => a + c.charCodeAt(0), 0) * 37
  );

  /* ---------------- road ---------------- */
  const roadGeo = ribbon(pts, normals, -half, half, 0, length, 8);
  const roadTex = roadTexture(theme);
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    color: 0xffffff,
    roughness: 0.93,
    metalness: 0.05,
    envMapIntensity: 0.4,
    side: THREE.FrontSide,
  });
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.receiveShadow = true;
  group.add(road);

  // painted edge lines
  const lineMat = new THREE.MeshStandardMaterial({
    color: 0xe8e4d6,
    roughness: 0.7,
    metalness: 0,
    emissive: 0x2a2620,
    side: THREE.FrontSide,
  });
  for (const side of [-1, 1]) {
    const g = ribbon(
      pts,
      normals,
      side * (half - 0.55) - 0.08,
      side * (half - 0.55) + 0.08,
      0.015,
      length,
      8
    );
    const l = new THREE.Mesh(g, lineMat);
    l.receiveShadow = true;
    group.add(l);
  }

  // start grid slots
  const slotMat = new THREE.MeshBasicMaterial({
    color: 0xdedacc,
    transparent: true,
    opacity: 0.7,
  });
  const slotGeos = [];
  for (let row = 0; row < 3; row++) {
    for (let side = -1; side <= 1; side += 2) {
      const back = 13 + row * 9;
      const p = pts[mod(N - Math.round(back / segLen), N)];
      const t = tangents[mod(N - Math.round(back / segLen), N)];
      const n = normals[mod(N - Math.round(back / segLen), N)];
      const c = p.clone().addScaledVector(n, side * 3.6);
      slotGeos.push(quadGeometry(c, t, n, 2.2, 0.1, 0.018));
      const l1 = quadGeometry(
        c.clone().addScaledVector(t, -1.4).addScaledVector(n, -1.1),
        t,
        n,
        0.1,
        2.8,
        0.018
      );
      const l2 = quadGeometry(
        c.clone().addScaledVector(t, -1.4).addScaledVector(n, 1.1),
        t,
        n,
        0.1,
        2.8,
        0.018
      );
      slotGeos.push(l1, l2);
    }
  }
  const slots = new THREE.Mesh(mergeGeometries(slotGeos, false), slotMat);
  slotGeos.forEach((g) => g.dispose());
  slots.position.y = 0;
  group.add(slots);

  // start line
  const startQuad = quadGeometry(pts[0], tangents[0], normals[0], def.width, 2.6, 0.02);
  const startLine = new THREE.Mesh(
    startQuad,
    new THREE.MeshStandardMaterial({
      map: checkerTexture(),
      roughness: 0.6,
      metalness: 0,
      side: THREE.DoubleSide,
    })
  );
  startLine.receiveShadow = true;
  group.add(startLine);

  /* ---------------- runoff ---------------- */
  const runoffTex = groundTexture(theme.runoff);
  const runoffMat = new THREE.MeshStandardMaterial({
    map: runoffTex,
    color: theme.runoffTint,
    roughness: 1,
    metalness: 0,
    side: THREE.FrontSide,
  });
  for (const side of [-1, 1]) {
    const g = ribbon(
      pts,
      normals,
      side * (half + 0.28),
      side * (half + runoff),
      -0.035,
      length,
      12
    );
    const m = new THREE.Mesh(g, runoffMat);
    m.receiveShadow = true;
    group.add(m);
  }

  /* ---------------- ground ---------------- */
  const groundTex = cloneTex(groundTexture(theme.ground), 160, 160);
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    color: theme.groundTint,
    roughness: 1,
    metalness: 0,
  });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(groundRadius, 72), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.16;
  ground.receiveShadow = true;
  group.add(ground);

  /* ---------------- kerbs ---------------- */
  const kerbCount = N * 2;
  const kerbGeo = new THREE.BoxGeometry(segLen * 1.02, 0.1, 0.8);
  const kerbMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.75,
    metalness: 0.02,
  });
  const kerbs = new THREE.InstancedMesh(kerbGeo, kerbMat, kerbCount);
  const dummy = new THREE.Object3D();
  const cA = new THREE.Color(theme.curbA);
  const cB = new THREE.Color(theme.curbB);
  let ki = 0;
  for (let i = 0; i < N; i++) {
    const p = pts[i];
    const t = tangents[i];
    const n = normals[i];
    const rotY = Math.atan2(-t.z, t.x);
    for (const side of [-1, 1]) {
      const off = side * (half + 0.34);
      dummy.position.set(p.x + n.x * off, 0.04, p.z + n.z * off);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      kerbs.setMatrixAt(ki, dummy.matrix);
      kerbs.setColorAt(ki, Math.floor(i / 2) % 2 === 0 ? cA : cB);
      ki++;
    }
  }
  kerbs.instanceMatrix.needsUpdate = true;
  if (kerbs.instanceColor) kerbs.instanceColor.needsUpdate = true;
  kerbs.receiveShadow = true;
  group.add(kerbs);

  /* ---------------- barriers ---------------- */
  const barrierInfo = buildBarriers(
    group,
    theme,
    pts,
    normals,
    barrierOff,
    N,
    segLen,
    rng
  );

  /* ---------------- grandstands + pit + gantry ---------------- */
  const stands = [];
  const standGroup = new THREE.Group();
  group.add(standGroup);
  const crowdTex = crowdTexture(theme.accent);
  const standFractions = [0.985, 0.12, 0.52];
  for (let i = 0; i < standFractions.length; i++) {
    const idx = Math.floor(N * standFractions[i]) % N;
    const p = pts[idx];
    const n = normals[idx];
    const side = 1;
    const stand = makeGrandstand(theme, crowdTex, 26 + i * 5);
    const off = half + runoff + 5.5;
    stand.position.set(p.x + n.x * off * side, -0.05, p.z + n.z * off * side);
    const look = new THREE.Vector3(p.x, 0, p.z);
    look.y = 3;
    stand.lookAt(look);
    group.add(stand);
    stands.push(stand);
  }

  // pit / control building on the other side of the start straight
  {
    const idx = Math.floor(N * 0.03);
    const p = pts[idx];
    const n = normals[idx];
    const pit = makePitBuilding(theme);
    const off = -(half + runoff + 15);
    pit.position.set(p.x + n.x * off, 0, p.z + n.z * off);
    pit.lookAt(new THREE.Vector3(p.x, 5, p.z));
    group.add(pit);
  }

  const gantry = makeGantry(def, theme);
  gantry.position.copy(pts[0]);
  gantry.rotation.y = Math.atan2(-tangents[0].z, tangents[0].x);
  group.add(gantry);

  /* ---------------- boost pads ---------------- */
  const padData = [];
  const padTex = chevronTexture(theme.accent2);
  padTex.wrapS = padTex.wrapT = THREE.ClampToEdgeWrapping;
  const padGlowTex = glowTexture();
  const fractions =
    def.id === "longrun" ? [0.1, 0.27, 0.44, 0.61, 0.78, 0.93] : [0.22, 0.52, 0.8];
  const padMeshes = [];
  for (let i = 0; i < fractions.length; i++) {
    const idx = Math.floor(N * fractions[i]) % N;
    const p = pts[idx];
    const t = tangents[idx];
    const n = normals[idx];
    const lane = (i % 3 === 0 ? -3 : i % 3 === 1 ? 3.2 : 0) * (def.width / 15);
    const c = p.clone().addScaledVector(n, lane);
    const pm = new THREE.MeshBasicMaterial({
      map: padTex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      color: 0xffffff,
    });
    const pad = new THREE.Mesh(quadGeometry(c, t, n, 5.2, 9.5, 0.035), pm);
    pad.renderOrder = 2;
    group.add(pad);
    padMeshes.push(pm);
    const gm = new THREE.MeshBasicMaterial({
      map: padGlowTex,
      color: new THREE.Color(theme.accent2),
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const glow = new THREE.Mesh(quadGeometry(c, t, n, 13, 20, 0.028), gm);
    group.add(glow);
    padData.push({ x: c.x, z: c.z, index: idx, cooldown: 0, mesh: pad });
  }

  /* ---------------- billboards ---------------- */
  const sponsorData = [
    { text: "ASTRAL", sub: "ENERGY", bg: "#0c101c", fg: "#f2f6ff", accent: theme.accent },
    { text: "HELIX", sub: "TYRES", bg: "#f0e9d8", fg: "#161721", accent: "#ff5a2b" },
    { text: "VANTA", sub: "NITRO", bg: "#090b12", fg: "#ffffff", accent: theme.accent2 },
    { text: "APEX", sub: "VELOCITY", bg: "#101018", fg: "#ffffff", accent: theme.accent },
    { text: "TURBO", sub: "GRID", bg: "#13101f", fg: "#e9e5ff", accent: "#b26bff" },
    { text: "NOVA", sub: "OIL", bg: "#1b0d0a", fg: "#ffe7c2", accent: "#ff9a3c" },
  ];
  for (let i = 0; i < 7; i++) {
    const idx = Math.floor(((i + 0.6) / 7) * N) % N;
    const p = pts[idx];
    const n = normals[idx];
    const side = i % 2 === 0 ? 1 : -1;
    const off = half + runoff + 3.2;
    const data = sponsorData[i % sponsorData.length];
    const board = makeBillboard(data, 8.5, 2.6);
    board.position.set(p.x + n.x * off * side, 1.4, p.z + n.z * off * side);
    board.lookAt(new THREE.Vector3(p.x, 2.2, p.z));
    group.add(board);
  }

  /* ---------------- props ---------------- */
  const coarse = [];
  for (let i = 0; i < N; i += 3) coarse.push(pts[i]);
  const isClear = (x, z, minDist) => {
    const m2 = minDist * minDist;
    for (let i = 0; i < coarse.length; i++) {
      const dx = x - coarse[i].x;
      const dz = z - coarse[i].z;
      if (dx * dx + dz * dz < m2) return false;
    }
    return true;
  };
  const scatter = (geo, mat, count, opts) => {
    const max = count;
    const inst = new THREE.InstancedMesh(geo, mat, max);
    let placed = 0;
    let guard = 0;
    const d = new THREE.Object3D();
    while (placed < max && guard < max * 22) {
      guard++;
      const idx = Math.floor(rng() * N);
      const p = pts[idx];
      const n = normals[idx];
      const side = rng() < 0.5 ? -1 : 1;
      const off = opts.min + rng() * opts.range;
      const x = p.x + n.x * off * side;
      const z = p.z + n.z * off * side;
      if (!isClear(x, z, opts.clear)) continue;
      const s = opts.sMin + rng() * (opts.sMax - opts.sMin);
      d.position.set(x, opts.y ?? 0, z);
      d.rotation.set(0, rng() * TAU, 0);
      d.scale.set(s, s * (opts.yScale ? opts.yScale[0] + rng() * (opts.yScale[1] - opts.yScale[0]) : 1), s);
      d.updateMatrix();
      inst.setMatrixAt(placed, d.matrix);
      if (opts.tint) {
        const c = new THREE.Color(opts.tint);
        c.multiplyScalar(0.85 + rng() * 0.3);
        inst.setColorAt(placed, c);
      }
      placed++;
    }
    inst.count = placed;
    inst.castShadow = !!opts.shadow;
    inst.receiveShadow = false;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
    return inst;
  };

  buildThemeProps(theme, group, pts, N, half, runoff, rng, isClear, scatter);

  /* ---------------- distant scenery ---------------- */
  group.add(buildRidges(theme));
  buildDistant(theme, group, rng);

  /* ---------------- animated bits ---------------- */
  const padMeshesAll = padMeshes;
  let padScroll = 0;

  const track = {
    def,
    theme,
    group,
    curve,
    samples: pts,
    tangents,
    normals,
    curv,
    N,
    length,
    segLen,
    width: def.width,
    half,
    runoff,
    barrierOff,
    pads: padData,
    stands,
    startLights: gantry.userData.lights,
    startLightPanel: gantry.userData.panel,
    isClear,
    update(dt) {
      padScroll += dt * 1.4;
      padTex.offset.y = -padScroll * 0.4;
      for (const m of padMeshesAll) {
        m.opacity = 0.66 + Math.sin(performance.now() * 0.006) * 0.22;
      }
    },
    setStartLights(count, green) {
      const lights = gantry.userData.lights;
      for (let i = 0; i < lights.length; i++) {
        const mat = lights[i].material;
        if (green) mat.color.setHex(0x35ff8a);
        else if (i < count) mat.color.setHex(0xff2a12);
        else mat.color.setHex(0x250606);
      }
    },
    sampleAt(dist) {
      const idx = mod(Math.floor(dist / segLen), N);
      return { p: pts[idx], t: tangents[idx], n: normals[idx], idx };
    },
    /* Smooth arc-length lookup with interpolated point, heading, normal and
       curvature. Used by the AI and race logic thousands of times a second. */
    sampleAtDistance(dist) {
      const d = mod(dist, length);
      const f = d / segLen;
      const base = Math.floor(f);
      const i0 = base % N;
      const i1 = (i0 + 1) % N;
      const k = f - base;
      const p0 = pts[i0];
      const p1 = pts[i1];
      const px = p0.x + (p1.x - p0.x) * k;
      const pz = p0.z + (p1.z - p0.z) * k;
      let tx = tangents[i0].x + (tangents[i1].x - tangents[i0].x) * k;
      let tz = tangents[i0].z + (tangents[i1].z - tangents[i0].z) * k;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      return {
        x: px,
        z: pz,
        tx,
        tz,
        nx: -tz,
        nz: tx,
        idx: i0,
        curvature: curv[i0] + (curv[i1] - curv[i0]) * k,
        progress: d,
      };
    },
  };

  return track;
}

function ribbon(pts, normals, inner, outer, y, length, vScale) {
  const N = pts.length;
  const positions = [];
  const uvs = [];
  const indices = [];
  let dist = 0;
  for (let i = 0; i <= N; i++) {
    const k = i % N;
    const p = pts[k];
    const n = normals[k];
    if (i > 0) {
      const prev = pts[(i - 1) % N];
      dist += Math.hypot(p.x - prev.x, p.z - prev.z);
    }
    positions.push(p.x + n.x * outer, y, p.z + n.z * outer);
    positions.push(p.x + n.x * inner, y, p.z + n.z * inner);
    const v = (i / N) * (length / vScale);
    uvs.push(0, v, 1, v);
  }
  // Mirroring the offsets reverses the vertex order, so flip the winding too.
  // Every ribbon is a horizontal surface viewed from above.
  const flip = outer > inner;
  for (let i = 0; i < N; i++) {
    const a = 2 * i;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (flip) indices.push(a, c, b, b, c, d);
    else indices.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const norm = geo.attributes.normal;
  for (let i = 0; i < norm.count; i++) norm.setXYZ(i, 0, 1, 0);
  norm.needsUpdate = true;
  return geo;
}

/* --------------------------------------------------------------------------
   barriers
   -------------------------------------------------------------------------- */

function buildBarriers(group, theme, pts, normals, offset, N, segLen, rng) {
  const style = theme.barrierStyle;
  const mat = new THREE.MeshStandardMaterial({
    color: theme.barrier,
    metalness: style === "guardrail" ? 0.75 : 0.35,
    roughness: style === "guardrail" ? 0.42 : 0.8,
    side: THREE.DoubleSide,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: theme.barrierGlow,
    transparent: true,
    opacity: theme.night ? 0.9 : 0.35,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  if (style === "markers") {
    const poleGeo = new THREE.BoxGeometry(0.14, 1.7, 0.14);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xd3c4a6, roughness: 0.9 });
    const tipGeo = new THREE.BoxGeometry(0.22, 0.24, 0.22);
    const tipMat = new THREE.MeshBasicMaterial({ color: 0xff9a3c });
    const count = Math.floor(N / 12) * 2;
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, count);
    const tips = new THREE.InstancedMesh(tipGeo, tipMat, count);
    const d = new THREE.Object3D();
    let i = 0;
    for (const side of [-1, 1]) {
      for (let k = 0; k < N; k += 12) {
        const p = pts[k];
        const n = normals[k];
        const x = p.x + n.x * (offset + 0.5) * side;
        const z = p.z + n.z * (offset + 0.5) * side;
        d.position.set(x, 0.85, z);
        d.rotation.set(0, Math.atan2(-n.z, n.x), 0);
        d.updateMatrix();
        poles.setMatrixAt(i, d.matrix);
        d.position.y = 1.72;
        d.updateMatrix();
        tips.setMatrixAt(i, d.matrix);
        i++;
      }
    }
    poles.count = i;
    tips.count = i;
    group.add(poles, tips);
    return { mat };
  }

  // vertical rail strip
  for (const side of [-1, 1]) {
    const pos = [];
    const idx = [];
    for (let i = 0; i <= N; i++) {
      const k = i % N;
      const p = pts[k];
      const n = normals[k];
      const x = p.x + n.x * offset * side;
      const z = p.z + n.z * offset * side;
      pos.push(x, 0.12, z);
      pos.push(x, style === "stone" ? 0.62 : 0.9, z);
    }
    for (let i = 0; i < N; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const rail = new THREE.Mesh(geo, mat);
    rail.receiveShadow = true;
    group.add(rail);

    // glow strip on top
    const glowGeo = ribbon2D(pts, normals, offset * side, 0.92, 1.8);
    const glow = new THREE.Mesh(glowGeo, glowMat);
    glow.renderOrder = 1;
    group.add(glow);

    if (style !== "stone") {
      const postGeo = new THREE.BoxGeometry(0.13, 0.95, 0.13);
      const postMat = new THREE.MeshStandardMaterial({
        color: 0x4a4d55,
        roughness: 0.6,
        metalness: 0.5,
      });
      const step = 4;
      const posts = new THREE.InstancedMesh(postGeo, postMat, Math.ceil(N / step));
      const d = new THREE.Object3D();
      let pi = 0;
      for (let k = 0; k < N; k += step) {
        const p = pts[k];
        const n = normals[k];
        d.position.set(
          p.x + n.x * (offset + 0.15) * side,
          0.45,
          p.z + n.z * (offset + 0.15) * side
        );
        d.rotation.y = Math.atan2(-n.z, n.x);
        d.updateMatrix();
        posts.setMatrixAt(pi++, d.matrix);
      }
      posts.count = pi;
      group.add(posts);
    }
  }

  return { mat };
}

function ribbon2D(pts, normals, offset, y, width) {
  const N = pts.length;
  const positions = [];
  const indices = [];
  for (let i = 0; i <= N; i++) {
    const k = i % N;
    const p = pts[k];
    const n = normals[k];
    const x = p.x + n.x * offset;
    const z = p.z + n.z * offset;
    positions.push(x, y, z);
    positions.push(x, y + width * 0.06, z);
  }
  for (let i = 0; i < N; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/* --------------------------------------------------------------------------
   structures
   -------------------------------------------------------------------------- */

function makeGrandstand(theme, crowdTex, width) {
  const g = new THREE.Group();
  const concrete = new THREE.MeshStandardMaterial({
    color: 0x6a6570,
    roughness: 0.92,
    metalness: 0.05,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x22222c,
    roughness: 0.7,
    metalness: 0.3,
  });
  const steps = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(width, 1.2, 2.4), concrete);
    step.position.set(0, 0.6 + i * 1.1, -1.2 - i * 2.2);
    step.castShadow = true;
    step.receiveShadow = true;
    steps.add(step);
  }
  g.add(steps);

  const crowdMat = new THREE.MeshBasicMaterial({
    map: crowdTex,
    transparent: false,
  });
  const crowd = new THREE.Mesh(new THREE.PlaneGeometry(width - 2, 5.4), crowdMat);
  crowd.position.set(0, 3.1, -5.4);
  crowd.rotation.x = -0.12;
  g.add(crowd);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 3, 0.4, 8), roofMat);
  roof.position.set(0, 7.6, -5.4);
  roof.castShadow = true;
  g.add(roof);
  for (const x of [-width / 2 + 1, width / 2 - 1]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 7.6, 6), concrete);
    col.position.set(x, 3.8, -1.4);
    g.add(col);
  }

  const wall = new THREE.Mesh(new THREE.BoxGeometry(width + 4, 1.0, 0.5), roofMat);
  wall.position.set(0, 0.5, 0.3);
  g.add(wall);
  return g;
}

function makePitBuilding(theme) {
  const g = new THREE.Group();
  const tex = windowsTexture(1);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1d202b,
    map: tex,
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity: theme.night ? 1.8 : 0.35,
    roughness: 0.6,
    metalness: 0.25,
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(38, 9, 14), bodyMat);
  body.position.set(0, 4.5, -7);
  body.castShadow = true;
  g.add(body);
  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(40, 0.5, 15),
    new THREE.MeshStandardMaterial({ color: 0x0b0c11, roughness: 0.6, metalness: 0.4 })
  );
  trim.position.set(0, 9.2, -7);
  g.add(trim);
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 2.2),
    new THREE.MeshBasicMaterial({
      map: bannerTexture({
        text: "APEX PIT",
        sub: "VELOCITY WORKS",
        bg: "#0b0d14",
        fg: "#f6f7ff",
        accent: theme.accent,
      }),
    })
  );
  banner.position.set(0, 4.6, 0.15);
  g.add(banner);
  return g;
}

function makeGantry(def, theme) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({
    color: 0x262733,
    roughness: 0.48,
    metalness: 0.7,
  });
  const width = def.width + 8;
  for (const side of [-1, 1]) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.9, 8.2, 0.9), metal);
    tower.position.set(0, 4.1, side * (def.width / 2 + 4));
    tower.castShadow = true;
    g.add(tower);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.5, 2.2), metal);
    foot.position.set(0, 0.25, side * (def.width / 2 + 4));
    g.add(foot);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.4, width), metal);
  beam.position.set(0, 7.9, 0);
  beam.castShadow = true;
  g.add(beam);

  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(width - 1.2, 1.7),
    new THREE.MeshBasicMaterial({
      map: bannerTexture({
        text: def.name,
        sub: def.subtitle + "  ·  APEX VELOCITY",
        bg: "#0a0c12",
        fg: "#f7f7ff",
        accent: theme.accent,
      }),
    })
  );
  banner.position.set(-0.54, 6.65, 0);
  banner.rotation.y = -Math.PI / 2;
  g.add(banner);

  const panel = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 1.5, 6.2),
    new THREE.MeshStandardMaterial({ color: 0x08090d, roughness: 0.5, metalness: 0.5 })
  );
  panel.position.set(-0.58, 4.9, 0);
  g.add(panel);

  const lights = [];
  const lightGeo = new THREE.SphereGeometry(0.34, 12, 10);
  for (let i = 0; i < 5; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0x250606 });
    const s = new THREE.Mesh(lightGeo, mat);
    s.position.set(-0.72, 4.9, -2.2 + i * 1.1);
    g.add(s);
    lights.push(s);
  }

  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.08, width - 1),
    new THREE.MeshBasicMaterial({ color: theme.accent })
  );
  strip.position.set(-0.58, 7.2, 0);
  g.add(strip);

  g.userData.lights = lights;
  g.userData.panel = panel;
  return g;
}

function makeBillboard(data, w, h) {
  const g = new THREE.Group();
  const frame = new THREE.MeshStandardMaterial({
    color: 0x20212a,
    roughness: 0.6,
    metalness: 0.4,
  });
  const tex = bannerTexture({ ...data, key: data.text + data.sub + data.accent });
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })
  );
  board.position.set(0, 3.9, 0.1);
  g.add(board);
  const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.2), frame);
  back.position.set(0, 3.9, 0);
  g.add(back);
  for (const x of [-w / 2 + 1, w / 2 - 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4, 0.22), frame);
    post.position.set(x, 1.7, -0.15);
    post.castShadow = true;
    g.add(post);
  }
  return g;
}

/* --------------------------------------------------------------------------
   theme props
   -------------------------------------------------------------------------- */

function makePineGeo() {
  const parts = [
    { geo: new THREE.CylinderGeometry(0.16, 0.24, 2.4, 6), pos: [0, 1.2, 0], color: 0x3b2a1c },
    { geo: new THREE.ConeGeometry(1.7, 3.0, 7), pos: [0, 3.0, 0], color: 0x1c3a2a },
    { geo: new THREE.ConeGeometry(1.35, 2.6, 7), pos: [0, 4.3, 0], color: 0x224732 },
    { geo: new THREE.ConeGeometry(0.95, 2.2, 7), pos: [0, 5.6, 0], color: 0x2a553b },
  ];
  return mergeColored(parts).geometry;
}

function makePalmGeo() {
  const parts = [
    { geo: new THREE.CylinderGeometry(0.16, 0.28, 6, 6), pos: [0, 3, 0], rot: [0, 0, 0.06], color: 0x5b432b },
    { geo: new THREE.SphereGeometry(0.18, 6, 5), pos: [0.2, 6.0, 0], color: 0x6e5232 },
  ];
  const frond = new THREE.SphereGeometry(1, 7, 4);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    parts.push({
      geo: frond,
      pos: [Math.cos(a) * 1.15, 6.1 - 0.1 * Math.abs(Math.cos(a)), Math.sin(a) * 1.15],
      rot: [0.35, -a, 0.5],
      scale: [1.7, 0.06, 0.45],
      color: i % 2 ? 0x1d5030 : 0x26653c,
    });
  }
  return mergeColored(parts).geometry;
}

function makeCactusGeo() {
  const parts = [
    { geo: new THREE.CylinderGeometry(0.34, 0.42, 2.8, 8), pos: [0, 1.4, 0], color: 0x3d5d34 },
    { geo: new THREE.SphereGeometry(0.35, 8, 6), pos: [0, 2.8, 0], color: 0x476b3b },
    {
      geo: new THREE.CylinderGeometry(0.2, 0.22, 1.0, 6),
      pos: [0.55, 1.9, 0],
      rot: [0, 0, -1.05],
      color: 0x3d5d34,
    },
    { geo: new THREE.CylinderGeometry(0.2, 0.22, 1.0, 6), pos: [0.88, 2.2, 0], color: 0x476b3b },
    {
      geo: new THREE.CylinderGeometry(0.18, 0.2, 0.8, 6),
      pos: [-0.48, 2.2, 0],
      rot: [0, 0, 1.05],
      color: 0x3d5d34,
    },
  ];
  return mergeColored(parts).geometry;
}

function makeRockGeo() {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const pos = geo.attributes.position;
  const rng = mulberry32(999);
  for (let i = 0; i < pos.count; i++) {
    const s = 0.75 + rng() * 0.5;
    pos.setXYZ(i, pos.getX(i) * s, pos.getY(i) * s * 0.7, pos.getZ(i) * s);
  }
  geo.computeVertexNormals();
  return geo;
}

function makeDeadTreeGeo() {
  const parts = [
    { geo: new THREE.CylinderGeometry(0.14, 0.3, 4, 5), pos: [0, 2, 0], color: 0x362827 },
    {
      geo: new THREE.CylinderGeometry(0.07, 0.14, 2, 4),
      pos: [0.65, 3.4, 0],
      rot: [0, 0, -0.75],
      color: 0x2a1e1e,
    },
    {
      geo: new THREE.CylinderGeometry(0.06, 0.12, 1.8, 4),
      pos: [-0.6, 3.0, 0.2],
      rot: [0, 0, 0.85],
      color: 0x2a1e1e,
    },
    {
      geo: new THREE.CylinderGeometry(0.05, 0.09, 1.4, 4),
      pos: [0.2, 4.2, -0.5],
      rot: [0.7, 0, -0.5],
      color: 0x332424,
    },
  ];
  return mergeColored(parts).geometry;
}

function makeStreetPoleGeo() {
  const parts = [
    { geo: new THREE.CylinderGeometry(0.08, 0.13, 5.5, 6), pos: [0, 2.75, 0], color: 0x282b37 },
    {
      geo: new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6),
      pos: [0.75, 5.45, 0],
      rot: [0, 0, Math.PI / 2],
      color: 0x282b37,
    },
  ];
  const mesh = mergeColored(parts);
  return mesh.geometry;
}

function buildThemeProps(theme, group, pts, N, half, runoff, rng, isClear, scatter) {
  const base = half + runoff + 4;
  const rockMat = new THREE.MeshStandardMaterial({
    color: theme.prop === "volcano" ? 0x3a2c2c : 0x857664,
    roughness: 1,
    metalness: 0,
    vertexColors: false,
  });

  if (theme.prop === "coast") {
    const palmGeo = makePalmGeo();
    const palmMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0,
    });
    scatter(palmGeo, palmMat, 90, {
      min: base + 2,
      range: 85,
      clear: half + runoff + 3,
      sMin: 0.75,
      sMax: 1.35,
      yScale: [0.85, 1.15],
      shadow: true,
    });
    const rockGeo = makeRockGeo();
    scatter(rockGeo, rockMat, 44, {
      min: base + 1,
      range: 60,
      clear: half + runoff + 2,
      sMin: 0.7,
      sMax: 3.2,
      shadow: true,
      tint: 0xb8a58c,
    });
    const bushGeo = new THREE.IcosahedronGeometry(1, 1);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x29432a, roughness: 1 });
    scatter(bushGeo, bushMat, 60, {
      min: base,
      range: 45,
      clear: half + runoff + 2,
      sMin: 0.5,
      sMax: 1.5,
      yScale: [0.5, 0.9],
      shadow: true,
    });
  } else if (theme.prop === "desert") {
    const cactusGeo = makeCactusGeo();
    const cactusMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
    });
    scatter(cactusGeo, cactusMat, 72, {
      min: base + 2,
      range: 80,
      clear: half + runoff + 3,
      sMin: 0.8,
      sMax: 1.5,
      shadow: true,
    });
    const rockGeo = makeRockGeo();
    scatter(rockGeo, rockMat, 80, {
      min: base,
      range: 110,
      clear: half + runoff + 2,
      sMin: 0.8,
      sMax: 4.5,
      shadow: true,
      tint: 0xa97350,
    });
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x76663a, roughness: 1 });
    scatter(new THREE.IcosahedronGeometry(1, 1), bushMat, 70, {
      min: base,
      range: 45,
      clear: half + runoff + 2,
      sMin: 0.35,
      sMax: 1.1,
      yScale: [0.5, 0.8],
      shadow: true,
    });
    buildMesas(theme, group, rng, 900);
  } else if (theme.prop === "alpine") {
    const pineGeo = makePineGeo();
    const pineMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
    });
    scatter(pineGeo, pineMat, 220, {
      min: base + 2,
      range: 120,
      clear: half + runoff + 3,
      sMin: 0.7,
      sMax: 1.8,
      yScale: [0.9, 1.4],
      shadow: true,
    });
    const rockGeo = makeRockGeo();
    scatter(rockGeo, rockMat, 60, {
      min: base,
      range: 80,
      clear: half + runoff + 2,
      sMin: 0.6,
      sMax: 3.0,
      shadow: true,
      tint: 0x9aa4ac,
    });
    group.add(buildPeaks(theme));
  } else if (theme.prop === "forest") {
    const pineGeo = makePineGeo();
    const pineMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
    });
    scatter(pineGeo, pineMat, 250, {
      min: base + 1,
      range: 135,
      clear: half + runoff + 4,
      sMin: 1.0,
      sMax: 2.2,
      yScale: [1.0, 1.6],
      shadow: true,
    });
    const underMat = new THREE.MeshStandardMaterial({ color: 0x2c4a26, roughness: 1 });
    scatter(new THREE.IcosahedronGeometry(1, 1), underMat, 95, {
      min: base,
      range: 70,
      clear: half + runoff + 2,
      sMin: 0.7,
      sMax: 1.9,
      yScale: [0.45, 0.8],
      shadow: true,
    });
    const rockGeo = makeRockGeo();
    scatter(rockGeo, rockMat, 45, {
      min: base,
      range: 85,
      clear: half + runoff + 2,
      sMin: 0.6,
      sMax: 2.6,
      shadow: true,
      tint: 0x7c8370,
    });
  } else if (theme.prop === "city") {
    const winTextures = [windowsTexture(0), windowsTexture(1), windowsTexture(2)];
    const tints = [0x2b2e3d, 0x242634, 0x333546];
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    for (let v = 0; v < 3; v++) {
      const mat = new THREE.MeshStandardMaterial({
        color: tints[v],
        map: winTextures[v],
        emissive: 0xffffff,
        emissiveMap: winTextures[v],
        emissiveIntensity: 1.55,
        roughness: 0.65,
        metalness: 0.2,
      });
      const count = 70;
      const inst = new THREE.InstancedMesh(box, mat, count);
      let placed = 0;
      let guard = 0;
      const d = new THREE.Object3D();
      while (placed < count && guard < count * 20) {
        guard++;
        const idx = Math.floor(rng() * N);
        const p = pts[idx];
        const n = normalsAt(pts, idx, N);
        const side = rng() < 0.5 ? -1 : 1;
        const off = base + 8 + rng() * 120;
        const x = p.x + n.x * off * side;
        const z = p.z + n.z * off * side;
        if (!isClear(x, z, half + runoff + 12)) continue;
        const w = 8 + rng() * 18;
        const dep = 8 + rng() * 18;
        const h = 16 + rng() * (55 + v * 25);
        d.position.set(x, 0, z);
        d.rotation.set(0, rng() * TAU, 0);
        d.scale.set(w, h, dep);
        d.updateMatrix();
        inst.setMatrixAt(placed, d.matrix);
        placed++;
      }
      inst.count = placed;
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }

    // street lights
    const poleGeo = makeStreetPoleGeo();
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x2b2e3a,
      roughness: 0.6,
      metalness: 0.5,
    });
    const lampGeo = new THREE.BoxGeometry(1.0, 0.18, 0.4);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
    const count = Math.floor(N / 22) * 2;
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, count);
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, count);
    const d = new THREE.Object3D();
    let i = 0;
    for (let k = 0; k < N; k += 22) {
      for (const side of [-1, 1]) {
        const p = pts[k];
        const n = normalsAt(pts, k, N);
        const x = p.x + n.x * (base + 2) * side;
        const z = p.z + n.z * (base + 2) * side;
        d.position.set(x, 0, z);
        d.rotation.set(0, Math.atan2(-n.z, n.x), 0);
        d.updateMatrix();
        poles.setMatrixAt(i, d.matrix);
        d.position.set(x - n.x * side * 0.75, 5.45, z - n.z * side * 0.75);
        d.updateMatrix();
        lamps.setMatrixAt(i, d.matrix);
        i++;
      }
    }
    poles.count = i;
    lamps.count = i;
    group.add(poles, lamps);

    // extra neon billboards high above the barriers
    const neon = [
      { text: "NEON", sub: "DISTRICT", bg: "#0a0817", fg: "#ff5fae", accent: "#39edff" },
      { text: "24H", sub: "OPEN", bg: "#071010", fg: "#8cffe7", accent: "#ff3f95" },
      { text: "VOLT", sub: "COLA", bg: "#130807", fg: "#fff0d6", accent: "#ff5a2b" },
    ];
    for (let k = 0; k < 6; k++) {
      const idx = Math.floor(((k + 0.2) / 6) * N) % N;
      const p = pts[idx];
      const n = normalsAt(pts, idx, N);
      const side = k % 2 === 0 ? 1 : -1;
      const data = neon[k % neon.length];
      const sign = makeBillboard(data, 9, 3.2);
      sign.position.set(p.x + n.x * (half + runoff + 12) * side, 4.5, p.z + n.z * (half + runoff + 12) * side);
      sign.lookAt(new THREE.Vector3(p.x, 8, p.z));
      group.add(sign);
    }
  } else if (theme.prop === "salt") {
    const rockGeo = makeRockGeo();
    scatter(rockGeo, rockMat, 30, {
      min: base + 20,
      range: 130,
      clear: half + runoff + 18,
      sMin: 0.6,
      sMax: 2.8,
      shadow: true,
      tint: 0xb3a487,
    });
    // distance markers already built; add a few lonely posts
    const postMat = new THREE.MeshStandardMaterial({ color: 0x5b4a35, roughness: 1 });
    scatter(new THREE.CylinderGeometry(0.09, 0.11, 2.2, 5), postMat, 20, {
      min: base,
      range: 60,
      clear: half + runoff + 2,
      sMin: 0.8,
      sMax: 1.3,
      shadow: true,
    });
    buildMesas(theme, group, rng, 1200);
  } else if (theme.prop === "volcano") {
    const deadGeo = makeDeadTreeGeo();
    const deadMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    scatter(deadGeo, deadMat, 55, {
      min: base + 2,
      range: 90,
      clear: half + runoff + 3,
      sMin: 0.8,
      sMax: 1.8,
      shadow: true,
    });
    const rockGeo = makeRockGeo();
    scatter(rockGeo, rockMat, 90, {
      min: base,
      range: 110,
      clear: half + runoff + 2,
      sMin: 0.6,
      sMax: 4.8,
      shadow: true,
      tint: 0x54413d,
    });
    // lava pools
    const glowMat = new THREE.MeshBasicMaterial({
      map: glowTexture(),
      color: 0xff4a12,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const poolGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 26; i++) {
      const idx = Math.floor(rng() * N);
      const p = pts[idx];
      const n = normalsAt(pts, idx, N);
      const side = rng() < 0.5 ? -1 : 1;
      const off = base + 4 + rng() * 90;
      const x = p.x + n.x * off * side;
      const z = p.z + n.z * off * side;
      if (!isClear(x, z, half + runoff + 3)) continue;
      const pool = new THREE.Mesh(poolGeo, glowMat);
      pool.rotation.x = -Math.PI / 2;
      pool.rotation.z = rng() * TAU;
      pool.position.set(x, -0.05 + rng() * 0.03, z);
      const s = 6 + rng() * 18;
      pool.scale.set(s, s * (0.4 + rng() * 0.5), 1);
      group.add(pool);
    }
    buildVolcano(theme, group, rng);
  }
}

function normalsAt(pts, i, N) {
  const a = pts[mod(i - 1, N)];
  const b = pts[(i + 1) % N];
  const t = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
  return new THREE.Vector3(-t.z, 0, t.x);
}

function buildMesas(theme, group, rng, radiusBase) {
  const geo = new THREE.CylinderGeometry(0.7, 1, 1, 8, 5);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const low = new THREE.Color(theme.mountain);
  const high = new THREE.Color(theme.mountainFar);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + 0.5;
    c.copy(low).lerp(high, clamp(y + rng() * 0.15, 0, 1));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });
  const count = 10;
  const inst = new THREE.InstancedMesh(geo, mat, count);
  const d = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + rng() * 0.3;
    const r = radiusBase + rng() * 700;
    const w = 120 + rng() * 220;
    const h = 50 + rng() * 130;
    d.position.set(Math.cos(a) * r, h / 2 - 20, Math.sin(a) * r);
    d.scale.set(w, h, w * (0.6 + rng() * 0.7));
    d.rotation.y = rng() * TAU;
    d.updateMatrix();
    inst.setMatrixAt(i, d.matrix);
  }
  inst.renderOrder = -1;
  group.add(inst);
}

function buildVolcano(theme, group, rng) {
  const a = 2.3;
  const r = 1000;
  const x = Math.cos(a) * r;
  const z = Math.sin(a) * r;
  const h = 520;
  const geo = new THREE.ConeGeometry(430, h, 12, 5);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const dark = new THREE.Color(0x1a1012);
  const red = new THREE.Color(0x7e2a1c);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = (pos.getY(i) + h / 2) / h;
    c.copy(dark).lerp(red, y * 0.9);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ vertexColors: true, fog: true })
  );
  mesh.position.set(x, h / 2 - 30, z);
  group.add(mesh);

  const crater = new THREE.Mesh(
    new THREE.TorusGeometry(90, 12, 8, 32),
    new THREE.MeshBasicMaterial({ color: 0xff4a12 })
  );
  crater.rotation.x = Math.PI / 2;
  crater.position.set(x, h - 40, z);
  group.add(crater);

  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture(),
      color: 0xff4a12,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  glow.position.set(x, h - 30, z);
  glow.scale.set(420, 220, 1);
  group.add(glow);
}

function buildDistant(theme, group, rng) {
  if (theme.id === "desert" || theme.id === "salt" || theme.id === "coast") {
    // extra far mesas layered behind the ridges
    const geo = new THREE.CylinderGeometry(0.7, 1, 1, 6, 3);
    const mat = new THREE.MeshBasicMaterial({ color: theme.mountainFar, fog: true });
    const inst = new THREE.InstancedMesh(geo, mat, 9);
    const d = new THREE.Object3D();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + rng() * 0.4;
      const r = 1400 + rng() * 500;
      const w = 260 + rng() * 330;
      const h = 90 + rng() * 160;
      d.position.set(Math.cos(a) * r, h / 2 - 25, Math.sin(a) * r);
      d.scale.set(w, h, w * 0.7);
      d.rotation.y = rng() * TAU;
      d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
    }
    inst.renderOrder = -2;
    group.add(inst);
  }
}

/* --------------------------------------------------------------------------
   APEX YARD — a colossal free-roam asphalt playground
   -------------------------------------------------------------------------- */

export function buildYard(def) {
  const theme = getTheme(def);
  const group = new THREE.Group();
  group.name = "yard";
  const HALF = 2550;
  const rng = mulberry32(5150);

  /* ---- the slab ---- */
  const slabTex = cloneTex(groundTexture("asphalt"), 450, 450);
  const slab = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2),
    new THREE.MeshStandardMaterial({
      map: slabTex,
      color: 0xb9b6ae,
      roughness: 0.94,
      metalness: 0.04,
      envMapIntensity: 0.3,
    })
  );
  slab.rotation.x = -Math.PI / 2;
  slab.receiveShadow = true;
  group.add(slab);

  const outerTex = cloneTex(groundTexture(theme.ground), 780, 780);
  const outer = new THREE.Mesh(
    new THREE.CircleGeometry(10200, 96),
    new THREE.MeshStandardMaterial({
      map: outerTex,
      color: theme.groundTint,
      roughness: 1,
      metalness: 0,
    })
  );
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.14;
  outer.receiveShadow = true;
  group.add(outer);

  group.add(buildRidges(theme));

  /* ---- painted markings ---- */
  const P = { pos: [], col: [], idx: [] };
  const pc = new THREE.Color();
  const addQuad = (x, z, w, l, rot, hex) => {
    const ca = Math.cos(rot);
    const sa = Math.sin(rot);
    const start = P.pos.length / 3;
    pc.setHex(hex);
    for (const [lx, lz] of [
      [-w / 2, -l / 2],
      [w / 2, -l / 2],
      [-w / 2, l / 2],
      [w / 2, l / 2],
    ]) {
      P.pos.push(x + lx * ca + lz * sa, 0.022, z - lx * sa + lz * ca);
      P.col.push(pc.r, pc.g, pc.b);
    }
    P.idx.push(start, start + 2, start + 1, start + 2, start + 3, start + 1);
  };
  const addRing = (cx, cz, radius, width, hex, segs = 72) => {
    const step = TAU / segs;
    for (let i = 0; i < segs; i++) {
      const a = i * step;
      addQuad(
        cx + Math.cos(a) * radius,
        cz + Math.sin(a) * radius,
        width,
        radius * step + 0.25,
        -a,
        hex
      );
    }
  };

  const white = 0xece8da;
  const accent = 0xffb03a;
  const cyan = 0x5fe6ff;

  // central runway + dashed centreline
  addQuad(0, 0, 4500, 57, 0, 0x6f6d68);
  addQuad(0, -28.4, 4500, 1.5, 0, white);
  addQuad(0, 28.4, 4500, 1.5, 0, white);
  for (let x = -2220; x < 2260; x += 34) addQuad(x, 0, 17, 1.45, 0, white);

  // start / finish checker band across the runway
  for (let i = 0; i < 14; i++) {
    for (let j = 0; j < 2; j++) {
      addQuad(
        -730 + j * 2.1,
        -27.3 + i * 4.1,
        2.0,
        4.0,
        0,
        (i + j) % 2 === 0 ? white : accent
      );
    }
  }

  // perimeter lane
  addQuad(0, -2418, 4830, 2.4, 0, white);
  addQuad(0, 2418, 4830, 2.4, 0, white);
  addQuad(-2418, 0, 2.4, 4830, 0, white);
  addQuad(2418, 0, 2.4, 4830, 0, white);
  addQuad(0, -2404, 4800, 0.8, 0, accent);
  addQuad(0, 2404, 4800, 0.8, 0, accent);
  addQuad(-2404, 0, 0.8, 4800, 0, accent);
  addQuad(2404, 0, 0.8, 4800, 0, accent);

  // giant drift circles
  addRing(-1080, -1290, 102, 1.5, white);
  addRing(-1080, -1290, 48, 0.9, cyan);
  addRing(1260, 1200, 132, 1.8, white);
  addRing(1260, 1200, 70, 1.1, accent);
  addRing(1260, 1200, 26, 0.9, cyan);
  addRing(-1080, 1290, 118, 1.6, accent);

  // apex chevrons down the runway
  for (const x of [-900, 360, 1500]) {
    addQuad(x - 12, -14, 5.0, 30, -0.62, accent);
    addQuad(x + 12, -14, 5.0, 30, 0.62, accent);
    addQuad(x - 12, 14, 5.0, 30, 0.62, accent);
    addQuad(x + 12, 14, 5.0, 30, -0.62, accent);
  }

  // parking bays along the north edge
  addQuad(0, 2226, 3900, 1.2, 0, white);
  for (let x = -1920; x <= 1920; x += 8.5) addQuad(x, 2322, 0.32, 186, 0, white);
  for (let x = -1920; x <= 1920; x += 34) addQuad(x, 2118, 13, 0.9, 0, accent);

  // grid for drift practice near the south-west pad
  for (let i = 0; i < 8; i++) {
    addQuad(-2100 + i * 22, -1980, 0.4, 160, 0, 0xdad6c8);
    addQuad(-2100 + 77, -1980 + i * 22 - 77, 160, 0.4, 0, 0xdad6c8);
  }

  const paintGeo = new THREE.BufferGeometry();
  paintGeo.setAttribute("position", new THREE.Float32BufferAttribute(P.pos, 3));
  paintGeo.setAttribute("color", new THREE.Float32BufferAttribute(P.col, 3));
  paintGeo.setIndex(P.idx);
  const paintMesh = new THREE.Mesh(
    paintGeo,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  paintMesh.renderOrder = 1;
  group.add(paintMesh);

  /* ---- tarmac logo ---- */
  const logoCanvas = makeCanvas(1024, 320);
  {
    const g = logoCanvas.getContext("2d");
    g.clearRect(0, 0, 1024, 320);
    g.save();
    g.translate(512, 160);
    g.rotate(-Math.PI / 2);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "rgba(245,240,225,.8)";
    g.font = '800 150px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.fillText("APEX YARD", 0, -28);
    g.fillStyle = "rgba(255,176,58,.85)";
    g.font = '600 34px "Chakra Petch", sans-serif';
    g.fillText("FREE ROAM  ·  NO LIMITS", 0, 78);
    g.restore();
  }
  const logo = new THREE.Mesh(
    new THREE.PlaneGeometry(220, 69),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(logoCanvas),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    })
  );
  logo.material.map.colorSpace = THREE.SRGBColorSpace;
  logo.material.map.userData.perTrack = true;
  logo.rotation.x = -Math.PI / 2;
  logo.position.set(-1755, 0.03, 0);
  group.add(logo);

  /* ---- perimeter jersey barriers ---- */
  const barGeo = new THREE.BoxGeometry(7.4, 0.95, 0.55);
  barGeo.translate(0, 0.475, 0);
  const barMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  const perSide = Math.ceil(5080 / 7.4);
  const barriers = new THREE.InstancedMesh(barGeo, barMat, perSide * 4);
  const bd = new THREE.Object3D();
  const bc = new THREE.Color();
  let bi = 0;
  for (let i = 0; i < perSide; i++) {
    const p = -2540 + i * 7.4;
    for (const side of [-1, 1]) {
      bd.position.set(p, 0, side * 2540);
      bd.rotation.set(0, 0, 0);
      bd.updateMatrix();
      barriers.setMatrixAt(bi, bd.matrix);
      bc.setHex(i % 17 === 0 ? 0xd7a13c : i % 2 ? 0x8b8983 : 0x74726d);
      barriers.setColorAt(bi++, bc);

      bd.position.set(side * 2540, 0, p);
      bd.rotation.set(0, Math.PI / 2, 0);
      bd.updateMatrix();
      barriers.setMatrixAt(bi, bd.matrix);
      bc.setHex(i % 17 === 0 ? 0xd7a13c : i % 2 ? 0x8b8983 : 0x74726d);
      barriers.setColorAt(bi++, bc);
    }
  }
  barriers.count = bi;
  barriers.instanceMatrix.needsUpdate = true;
  if (barriers.instanceColor) barriers.instanceColor.needsUpdate = true;
  group.add(barriers);

  /* ---- shipping containers ---- */
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  boxGeo.translate(0, 0.5, 0);
  const contSpecs = [
    { color: 0x8f3f2b, n: 22 },
    { color: 0x2e5f74, n: 22 },
    { color: 0x4b6b42, n: 20 },
    { color: 0xa2812f, n: 18 },
  ];
  for (const spec of contSpecs) {
    const mat = new THREE.MeshStandardMaterial({
      color: spec.color,
      roughness: 0.72,
      metalness: 0.35,
    });
    const inst = new THREE.InstancedMesh(boxGeo, mat, spec.n);
    const d = new THREE.Object3D();
    for (let i = 0; i < spec.n; i++) {
      const alongX = rng() < 0.72;
      const side = rng() < 0.5 ? -1 : 1;
      const w = 12 + rng() * 14;
      const h = 2.6 + (rng() < 0.25 ? 2.6 : 0);
      const dep = 2.6;
      let x, z;
      if (alongX) {
        x = (rng() * 2 - 1) * 1920;
        z = side * (2070 + rng() * 300);
      } else {
        x = side * (2070 + rng() * 300);
        // keep the central runway clear: park these along the flanks
        z = (rng() < 0.5 ? -1 : 1) * (500 + rng() * 1350);
      }
      d.position.set(x, 0, z);
      d.rotation.set(0, alongX ? 0 : Math.PI / 2, 0);
      d.scale.set(w, h, dep);
      d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
      if (rng() < 0.3) {
        d.position.y = h;
        d.scale.y = 1.8;
        d.updateMatrix();
        inst.setMatrixAt(i, d.matrix);
      }
    }
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }

  /* ---- tire stacks + cones ---- */
  const tireGeo = new THREE.TorusGeometry(0.62, 0.19, 7, 14);
  tireGeo.rotateX(Math.PI / 2);
  const tires = new THREE.InstancedMesh(
    tireGeo,
    new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.95 }),
    280
  );
  const td = new THREE.Object3D();
  let ti = 0;
  const tirePads = [
    [-1080, -1290],
    [1260, 1200],
    [-1980, 1560],
    [1860, -1800],
  ];
  for (const [cx, cz] of tirePads) {
    for (let s = 0; s < 4; s++) {
      const a = (s / 4) * TAU + 0.4;
      const sx = cx + Math.cos(a) * 150;
      const sz = cz + Math.sin(a) * 150;
      const stack = 2 + Math.floor(rng() * 4);
      for (let k = 0; k < stack && ti < 280; k++) {
        td.position.set(sx, 0.2 + k * 0.32, sz);
        td.rotation.set(0, rng() * TAU, 0);
        td.scale.setScalar(0.9 + rng() * 0.3);
        td.updateMatrix();
        tires.setMatrixAt(ti++, td.matrix);
      }
    }
  }
  tires.count = ti;
  tires.instanceMatrix.needsUpdate = true;
  group.add(tires);

  const coneGeo = new THREE.ConeGeometry(0.27, 0.72, 8);
  coneGeo.translate(0, 0.36, 0);
  const coneMat = new THREE.MeshStandardMaterial({
    color: 0xff6a1f,
    roughness: 0.6,
    emissive: 0x421200,
  });
  const cones = new THREE.InstancedMesh(coneGeo, coneMat, 140);
  const cd = new THREE.Object3D();
  let ci = 0;
  for (let i = 0; i < 30 && ci < 140; i++) {
    cd.position.set(-1170 + i * 74, 0, -450 + (i % 2 ? 9 : -9));
    cd.rotation.set(0, rng() * TAU, 0);
    cd.updateMatrix();
    cones.setMatrixAt(ci++, cd.matrix);
  }
  for (let i = 0; i < 40 && ci < 140; i++) {
    const a = (i / 40) * TAU;
    cd.position.set(1260 + Math.cos(a) * 306, 0, 1200 + Math.sin(a) * 306);
    cd.rotation.set(0, 0, 0);
    cd.updateMatrix();
    cones.setMatrixAt(ci++, cd.matrix);
  }
  cones.count = ci;
  cones.instanceMatrix.needsUpdate = true;
  group.add(cones);

  /* ---- light towers ---- */
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x4a4b50, roughness: 0.6, metalness: 0.55 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff1c4 });
  const towerSpots = [
    [-2100, -2100],
    [2100, -2100],
    [-2100, 2100],
    [2100, 2100],
    [0, -2370],
    [0, 2370],
    [-2370, 300],
    [2370, -300],
    [-1200, -420],
    [1200, 420],
    [420, -1200],
    [-420, 1200],
  ];
  for (const [x, z] of towerSpots) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.42, 26, 7), poleMat);
    pole.position.set(x, 13, z);
    group.add(pole);
    const head = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.5, 1.4), poleMat);
    head.position.set(x, 26, z);
    group.add(head);
    for (const lx of [-1.4, 1.4]) {
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.0), lampMat);
      lamp.position.set(x + lx, 25.9, z + 0.75);
      group.add(lamp);
    }
  }

  /* ---- start arch + billboards ---- */
  const metal = new THREE.MeshStandardMaterial({
    color: 0x22232a,
    roughness: 0.55,
    metalness: 0.6,
  });
  const ARCH_X = -660;
  for (const z of [-38, 38]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(1.3, 9, 1.3), metal);
    col.position.set(ARCH_X, 4.5, z);
    group.add(col);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.2, 79), metal);
  beam.position.set(ARCH_X, 8.7, 0);
  group.add(beam);
  const startBanner = new THREE.Mesh(
    new THREE.PlaneGeometry(46, 6.4),
    new THREE.MeshBasicMaterial({
      map: bannerTexture({
        text: "APEX YARD",
        sub: "FREE ROAM  ·  DRIFT FOREVER",
        bg: "#0a0c12",
        fg: "#f7f7ff",
        accent: theme.accent,
      }),
    })
  );
  startBanner.position.set(ARCH_X + 1, 7.2, 0);
  startBanner.rotation.y = -Math.PI / 2;
  group.add(startBanner);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.65;
    const x = Math.cos(a) * 2940;
    const z = Math.sin(a) * 2940;
    const board = makeBillboard(
      {
        text: i % 2 ? "HELIX" : "APEX",
        sub: i % 2 ? "TYRES · YARD" : "VELOCITY · FREE ROAM",
        bg: i % 2 ? "#e9e0cb" : "#0b0d13",
        fg: i % 2 ? "#161721" : "#ffffff",
        accent: i % 2 ? "#ff6a2b" : theme.accent2,
      },
      16,
      5
    );
    board.position.set(x, 0.4, z);
    board.lookAt(0, 4, 0);
    group.add(board);
  }

  /* ---- far warehouses ---- */
  const winTex = windowsTexture(0);
  const shedMat = new THREE.MeshStandardMaterial({
    color: 0x665f54,
    map: winTex,
    emissive: 0xffffff,
    emissiveMap: winTex,
    emissiveIntensity: 0.35,
    roughness: 0.9,
    metalness: 0.05,
  });
  const shedGeo = new THREE.BoxGeometry(1, 1, 1);
  shedGeo.translate(0, 0.5, 0);
  const sheds = new THREE.InstancedMesh(shedGeo, shedMat, 16);
  const sd = new THREE.Object3D();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + rng() * 0.2;
    const r = 3600 + rng() * 1500;
    sd.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    sd.rotation.set(0, -a + Math.PI / 2, 0);
    sd.scale.set(70 + rng() * 120, 18 + rng() * 30, 40 + rng() * 90);
    sd.updateMatrix();
    sheds.setMatrixAt(i, sd.matrix);
  }
  sheds.instanceMatrix.needsUpdate = true;
  group.add(sheds);

  /* ---- boost pads ---- */
  const padTex = chevronTexture(theme.accent2);
  padTex.wrapS = padTex.wrapT = THREE.ClampToEdgeWrapping;
  const padGlowTex = glowTexture();
  const padMats = [];
  const pads = [];
  const padSpots = [
    [-1440, 0],
    [-360, 0],
    [720, 0],
    [1800, 0],
    [1260, 1200],
    [-1080, -1290],
    [0, 1800],
    [0, -1800],
    [-1800, 600],
    [1800, -600],
  ];
  for (const [x, z] of padSpots) {
    const t = new THREE.Vector3(1, 0, 0);
    const n = new THREE.Vector3(0, 0, 1);
    const c = new THREE.Vector3(x, 0, z);
    const pm = new THREE.MeshBasicMaterial({
      map: padTex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      color: 0xffffff,
    });
    const pad = new THREE.Mesh(quadGeometry(c, t, n, 12, 20, 0.04), pm);
    pad.renderOrder = 2;
    group.add(pad);
    padMats.push(pm);
    const gm = new THREE.MeshBasicMaterial({
      map: padGlowTex,
      color: new THREE.Color(theme.accent2),
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    group.add(new THREE.Mesh(quadGeometry(c, t, n, 22, 30, 0.03), gm));
    pads.push({ x, z, cooldown: 0, mesh: pad });
  }

  /* ---- animated pads + track API ---- */
  let padScroll = 0;
  const startSample = {
    x: -760,
    z: 0,
    tx: 1,
    tz: 0,
    nx: 0,
    nz: 1,
    idx: 0,
    curvature: 0,
    progress: 0,
  };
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
    length: 20400,
    segLen: 1,
    width: HALF * 2,
    half: HALF,
    runoff: 0,
    barrierOff: 2540,
    pads,
    stands: [],
    startLights: [],
    startLightPanel: null,
    start: { x: -760, z: 0, yaw: Math.PI / 2, sample: startSample },
    isClear: () => true,
    update(dt) {
      padScroll += dt * 1.4;
      padTex.offset.y = -padScroll * 0.4;
      for (const m of padMats) {
        m.opacity = 0.66 + Math.sin(performance.now() * 0.006) * 0.22;
      }
    },
    setStartLights() {},
    sampleAt() {
      return { ...startSample, t: new THREE.Vector3(1, 0, 0) };
    },
    sampleAtDistance(dist) {
      const d = mod(dist, 20400);
      return { ...startSample, progress: d };
    },
  };
}

/* --------------------------------------------------------------------------
   cleanup
   -------------------------------------------------------------------------- */

export function disposeTrack(track) {
  if (!track || !track.group) return;
  track.group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      for (const key of ["map", "normalMap", "roughnessMap", "emissiveMap", "alphaMap"]) {
        const t = m[key];
        if (t && t.userData && t.userData.perTrack) t.dispose();
      }
      m.dispose();
    }
  });
  if (track.group.parent) track.group.parent.remove(track.group);
}
