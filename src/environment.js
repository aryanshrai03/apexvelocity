import * as THREE from "three";
import { scene, renderer, setBloom, setShadowSun } from "./engine.js";
import { skyTexture, studioSkyTexture, sunDirection } from "./textures.js";
import { TAU, mulberry32, clamp, makeCanvas } from "./util.js";

/* ==========================================================================
   GLOBAL LIGHT RIG
   ========================================================================== */

export const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.00035;
sun.shadow.normalBias = 0.025;
const sc = sun.shadow.camera;
sc.left = -85;
sc.right = 85;
sc.top = 85;
sc.bottom = -85;
sc.near = 20;
sc.far = 420;
scene.add(sun);
scene.add(sun.target);
setShadowSun(sun);

export const hemi = new THREE.HemisphereLight(0x9fb4d8, 0x1a1512, 0.9);
scene.add(hemi);

export const fillLight = new THREE.DirectionalLight(0x6fa8ff, 0.35);
scene.add(fillLight);

/* garage spot lights (toggled per mode) */
export const studioLights = new THREE.Group();
scene.add(studioLights);

function addSpot(color, intensity, pos, angle = 0.6, penumbra = 0.8) {
  const s = new THREE.SpotLight(color, intensity, 40, angle, penumbra, 1.6);
  s.position.set(pos[0], pos[1], pos[2]);
  s.target.position.set(0, 0.8, 0);
  s.castShadow = false;
  studioLights.add(s, s.target);
  return s;
}
addSpot(0xffd0a0, 58, [6.5, 9, 4.5]);
addSpot(0x7fd2ff, 34, [-9, 6.5, 2]);
addSpot(0xff5fa8, 26, [0, 5.5, -8]);

const studioGlow = new THREE.PointLight(0xff7a3a, 7, 22, 2);
studioGlow.position.set(0, 2.6, -5);
studioLights.add(studioGlow);

/* ==========================================================================
   ENVIRONMENTS
   ========================================================================== */

const pmrem = new THREE.PMREMGenerator(renderer);
pmrem.compileEquirectangularShader();
const envCache = new Map();

function envFrom(tex, key) {
  if (!envCache.has(key)) {
    envCache.set(key, pmrem.fromEquirectangular(tex).texture);
  }
  return envCache.get(key);
}

let sunDir = new THREE.Vector3(0.6, 0.6, 0.3).normalize();
let activeTheme = null;
let mode = "studio";

export function applyRaceEnvironment(theme) {
  mode = "race";
  activeTheme = theme;
  studioLights.visible = false;
  sunDir.copy(sunDirection(theme)).normalize();

  const sky = skyTexture(theme);
  scene.background = sky;
  scene.backgroundIntensity = 1;
  scene.backgroundBlurriness = 0;
  scene.environment = envFrom(sky, "sky:" + theme.id);
  scene.environmentIntensity = theme.envIntensity ?? 0.85;
  scene.fog = new THREE.Fog(theme.fog, theme.fogNear, theme.fogFar);

  sun.visible = true;
  sun.color.setHex(theme.sunColor);
  sun.intensity = theme.sunIntensity;
  sun.shadow.camera.left = -85;
  sun.shadow.camera.right = 85;
  sun.shadow.camera.top = 85;
  sun.shadow.camera.bottom = -85;
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 420;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = theme.night ? -0.0005 : -0.00035;
  sun.shadow.normalBias = 0.025;

  hemi.color.setHex(theme.hemiSky);
  hemi.groundColor.setHex(theme.hemiGround);
  hemi.intensity = theme.hemiIntensity;

  fillLight.color.setHex(theme.night ? 0x5577ff : 0x9bc4ff);
  fillLight.intensity = theme.night ? 0.28 : 0.22;

  renderer.toneMappingExposure = theme.exposure;
  setBloom(theme.bloom);
  followSun(0, 0);
}

export function applyStudioEnvironment() {
  mode = "studio";
  activeTheme = null;
  studioLights.visible = true;

  const sky = studioSkyTexture();
  scene.background = sky;
  scene.backgroundIntensity = 0.72;
  scene.environment = envFrom(sky, "studio");
  scene.environmentIntensity = 1.05;
  scene.fog = new THREE.Fog(0x05060a, 26, 85);

  sun.visible = true;
  sun.color.setHex(0xdfe8ff);
  sun.intensity = 1.15;
  sun.shadow.camera.left = -11;
  sun.shadow.camera.right = 11;
  sun.shadow.camera.top = 11;
  sun.shadow.camera.bottom = -11;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 40;
  sun.shadow.camera.updateProjectionMatrix();

  hemi.color.setHex(0x36405c);
  hemi.groundColor.setHex(0x07070a);
  hemi.intensity = 0.32;
  fillLight.intensity = 0.1;

  renderer.toneMappingExposure = 0.92;
  setBloom(0.2);
  sun.position.set(8, 13, 8);
  sun.target.position.set(0, 0.5, 0);
  sun.target.updateMatrixWorld();
}

/* Called every race frame so a tight 2048 shadow map follows the player. */
export function followSun(x, z) {
  if (mode === "studio") return;
  sun.position.set(x + sunDir.x * 190, sunDir.y * 190 + 8, z + sunDir.z * 190);
  sun.target.position.set(x, 0, z);
  sun.target.updateMatrixWorld();
}

/* ==========================================================================
   BACKGROUND RIDGES + MOUNTAINS
   ========================================================================== */

export function buildRidges(theme) {
  const group = new THREE.Group();
  const baseR = clamp(theme.fogFar * 1.35, 520, 1750);
  const layers = [
    { r: baseR, h: 120, color: theme.mountainFar, seed: 11, segments: 96 },
    { r: baseR * 0.82, h: 85, color: theme.mountain, seed: 27, segments: 96 },
  ];

  for (const layer of layers) {
    const rng = mulberry32(layer.seed);
    const positions = [];
    const indices = [];
    const N = layer.segments;
    const heights = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * TAU;
      const n =
        Math.sin(a * 3 + layer.seed) * 0.26 +
        Math.sin(a * 7 + layer.seed * 2) * 0.18 +
        Math.sin(a * 13 + layer.seed * 0.7) * 0.12 +
        (rng() - 0.5) * 0.22;
      const ridge = clamp(0.35 + n, 0.08, 1.25);
      heights.push(layer.h * ridge);
    }
    // smooth the ridge
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i <= N; i++) {
        heights[i] = (heights[(i - 1 + N) % N] + heights[i] * 2 + heights[(i + 1) % N]) / 4;
      }
    }
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * TAU;
      const x = Math.cos(a) * layer.r;
      const z = Math.sin(a) * layer.r;
      positions.push(x, -25, z);
      positions.push(x, heights[i], z);
    }
    for (let i = 0; i < N; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = new THREE.MeshBasicMaterial({
      color: layer.color,
      side: THREE.DoubleSide,
      fog: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -2;
    group.add(mesh);
  }
  return group;
}

/* Big snow peaks for the alpine theme. */
export function buildPeaks(theme) {
  const group = new THREE.Group();
  const rng = mulberry32(551);
  const count = 10;
  const geo = new THREE.ConeGeometry(1, 1, 6, 3);
  // vertex colors: grey base, snow cap
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const rock = new THREE.Color(0x4b4a53);
  const rock2 = new THREE.Color(0x6a6670);
  const snow = new THREE.Color(0xeaf3f8);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = clamp((y + 0.5) * 1.1, 0, 1);
    const c = t > 0.42 ? snow : t > 0.15 ? rock2 : rock;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });
  const inst = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + rng() * 0.25;
    const r = 700 + rng() * 550;
    const h = 180 + rng() * 220;
    dummy.position.set(Math.cos(a) * r, h / 2 - 20, Math.sin(a) * r);
    dummy.scale.set(150 + rng() * 170, h, 150 + rng() * 170);
    dummy.rotation.y = rng() * TAU;
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.renderOrder = -1;
  group.add(inst);
  return group;
}

/* ==========================================================================
   GARAGE
   ========================================================================== */

function garageWallTexture() {
  const c = makeCanvas(64, 512);
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, "#070a11");
  grad.addColorStop(0.45, "#0c121d");
  grad.addColorStop(0.7, "#172235");
  grad.addColorStop(0.86, "#223049");
  grad.addColorStop(1, "#0a0d15");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.x = 6;
  return tex;
}

function garageFloorTexture() {
  const S = 1024;
  const c = makeCanvas(S, S);
  const g = c.getContext("2d");
  const cx = S / 2;
  const rng = mulberry32(717);
  const bg = g.createRadialGradient(cx, cx, 40, cx, cx, S / 2);
  bg.addColorStop(0, "#151a24");
  bg.addColorStop(0.45, "#0d1017");
  bg.addColorStop(1, "#05070b");
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);

  // faint radial spokes
  g.strokeStyle = "rgba(140,170,210,.05)";
  g.lineWidth = 2;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * 80, cx + Math.sin(a) * 80);
    g.lineTo(cx + Math.cos(a) * 490, cx + Math.sin(a) * 490);
    g.stroke();
  }
  // concentric service rings
  for (let i = 1; i <= 5; i++) {
    const r = 70 + i * 82;
    g.strokeStyle = `rgba(120,160,215,${0.07 - i * 0.008})`;
    g.lineWidth = 1.5;
    g.setLineDash(i % 2 ? [26, 20] : []);
    g.beginPath();
    g.arc(cx, cx, r, 0, TAU);
    g.stroke();
  }
  g.setLineDash([]);
  // panel seams + scuffs
  g.strokeStyle = "rgba(0,0,0,.5)";
  g.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.moveTo(0, cx + (i - 1.5) * 170);
    g.lineTo(S, cx + (i - 1.5) * 170);
    g.stroke();
  }
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = `rgba(${160 + rng() * 50},${170 + rng() * 50},${190 + rng() * 50},${0.015 + rng() * 0.04})`;
    g.fillRect(rng() * S, rng() * S, 1 + rng() * 2, 1 + rng() * 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function buildGarageStage(themeAccent = "#ff6a2c") {
  const g = new THREE.Group();
  const accent = new THREE.Color(themeAccent);

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(38, 72),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: garageFloorTexture(),
      metalness: 0.7,
      roughness: 0.34,
      envMapIntensity: 1.35,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.02;
  floor.receiveShadow = true;
  g.add(floor);

  // Curved showroom wall.
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(25, 25, 16, 72, 1, true),
    new THREE.MeshBasicMaterial({
      map: garageWallTexture(),
      side: THREE.BackSide,
      fog: false,
    })
  );
  wall.position.y = 7.9;
  g.add(wall);

  const wallBand = new THREE.Mesh(
    new THREE.TorusGeometry(24.9, 0.022, 6, 128),
    new THREE.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  wallBand.rotation.x = Math.PI / 2;
  wallBand.position.y = 2.2;
  g.add(wallBand);

  // Wall-mounted light blades.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.3;
    const r = 24.6;
    const h = 3.4 + (i % 3) * 1.3;
    const mat = new THREE.MeshBasicMaterial({
      color: i % 3 === 1 ? 0x48e6ff : i % 3 === 2 ? 0xffd7ad : accent,
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const blade = new THREE.Mesh(new THREE.PlaneGeometry(0.14, h), mat);
    blade.position.set(Math.cos(a) * r, 2.6 + h / 2, Math.sin(a) * r);
    blade.rotation.y = -a + Math.PI / 2;
    g.add(blade);
  }

  // Overhead truss ring with a few practical fixtures.
  const trussMat = new THREE.MeshStandardMaterial({
    color: 0x14171f,
    metalness: 0.85,
    roughness: 0.36,
  });
  const truss = new THREE.Mesh(new THREE.TorusGeometry(11.8, 0.09, 6, 72), trussMat);
  truss.rotation.x = Math.PI / 2;
  truss.position.y = 8.6;
  g.add(truss);
  const truss2 = new THREE.Mesh(new THREE.TorusGeometry(9.4, 0.05, 5, 64), trussMat);
  truss2.rotation.x = Math.PI / 2;
  truss2.position.y = 9.6;
  g.add(truss2);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.4;
    const fixture = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.3, 0.7), trussMat);
    fixture.position.set(Math.cos(a) * 10.6, 8.25, Math.sin(a) * 10.6);
    fixture.rotation.y = -a;
    g.add(fixture);
    const lens = new THREE.Mesh(
      new THREE.PlaneGeometry(0.38, 0.5),
      new THREE.MeshBasicMaterial({ color: i % 2 ? 0xdff2ff : 0xffd2a0 })
    );
    lens.rotation.x = Math.PI / 2;
    lens.position.set(Math.cos(a) * 10.6, 8.08, Math.sin(a) * 10.6);
    g.add(lens);
  }

  const platform = new THREE.Mesh(
    new THREE.CylinderGeometry(5.4, 5.7, 0.26, 72),
    new THREE.MeshStandardMaterial({
      color: 0x171a23,
      metalness: 0.8,
      roughness: 0.34,
      envMapIntensity: 1.3,
    })
  );
  platform.position.y = 0.03;
  platform.receiveShadow = true;
  platform.castShadow = true;
  g.add(platform);

  const top = new THREE.Mesh(
    new THREE.CircleGeometry(5.32, 72),
    new THREE.MeshStandardMaterial({
      color: 0x10131b,
      metalness: 0.65,
      roughness: 0.24,
      envMapIntensity: 1.2,
    })
  );
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.165;
  top.receiveShadow = true;
  g.add(top);

  // neon rings on the dais
  const ringMat = new THREE.MeshBasicMaterial({
    color: accent,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(5.45, 0.038, 8, 128), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.19;
  g.add(ring);

  const ring2 = new THREE.Mesh(
    new THREE.TorusGeometry(4.4, 0.018, 6, 128),
    new THREE.MeshBasicMaterial({
      color: 0x48e6ff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  ring2.rotation.x = Math.PI / 2;
  ring2.position.y = 0.18;
  g.add(ring2);

  // radial ticks on the platform
  const tickMat = new THREE.MeshBasicMaterial({
    color: 0x9fb7d8,
    transparent: true,
    opacity: 0.28,
  });
  const tickGeo = new THREE.BoxGeometry(0.06, 0.012, 0.8);
  const ticks = new THREE.InstancedMesh(tickGeo, tickMat, 32);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * TAU;
    dummy.position.set(Math.cos(a) * 4.95, 0.17, Math.sin(a) * 4.95);
    dummy.rotation.y = -a + Math.PI / 2;
    dummy.updateMatrix();
    ticks.setMatrixAt(i, dummy.matrix);
  }
  g.add(ticks);

  // accent pool of light under the car
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.055,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.17;
  g.add(glow);

  // floating dust
  const rng = mulberry32(91);
  const count = 260;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rng() - 0.5) * 30;
    pos[i * 3 + 1] = rng() * 12;
    pos[i * 3 + 2] = (rng() - 0.5) * 30;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({
      color: 0xbfd4e8,
      size: 0.045,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  dust.name = "dust";
  g.add(dust);

  return g;
}
