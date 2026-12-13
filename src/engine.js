import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { clamp } from "./util.js";

export const canvas = document.getElementById("scene");

export const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: "high-performance",
  stencil: false,
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(
  58,
  window.innerWidth / window.innerHeight,
  0.15,
  2600
);
camera.position.set(10, 4, 10);

/* --------------------------------------------------------------------------
   post
   -------------------------------------------------------------------------- */

export const composer = new EffectComposer(renderer);
export const renderPass = new RenderPass(scene, camera);
export const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.4,
  0.55,
  0.82
);
composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

let bloomBase = 0.4;
let bloomTarget = 0.4;
let bloomBoost = 0;
let useBloom = true;

export function setBloom(strength) {
  bloomBase = strength;
  bloomTarget = strength;
}

export function setBloomBoost(v) {
  bloomBoost = clamp(v, 0, 1);
}

export function tickBloom(dt) {
  bloomTarget = bloomBase + bloomBoost * 0.55;
  bloomPass.strength += (bloomTarget - bloomPass.strength) * Math.min(1, dt * 5);
  bloomPass.radius = 0.55 + bloomBoost * 0.15;
}

/* --------------------------------------------------------------------------
   quality
   -------------------------------------------------------------------------- */

const PRESETS = [
  { dpr: 1.5, bloom: true, shadow: 2048 },
  { dpr: 1.25, bloom: true, shadow: 1536 },
  { dpr: 1.0, bloom: false, shadow: 1024 },
];

export const quality = {
  mode: "auto", // auto | high | low
  level: 0,
  fps: 60,
  _ema: 1 / 60,
  _hold: 0,
  _warmup: 2.5,
};

export let activeSun = null;
export function setShadowSun(sun) {
  activeSun = sun;
}

function applyDpr(dpr) {
  const ratio = Math.min(window.devicePixelRatio || 1, dpr);
  renderer.setPixelRatio(ratio);
  composer.setPixelRatio(ratio);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  composer.setSize(window.innerWidth, window.innerHeight);
  resizeBloom();
}

function resizeBloom() {
  const dpr = renderer.getPixelRatio();
  bloomPass.setSize(
    Math.max(2, Math.floor(window.innerWidth * dpr)),
    Math.max(2, Math.floor(window.innerHeight * dpr))
  );
}

function applyShadowSize(size) {
  if (!activeSun) return;
  if (activeSun.shadow.mapSize.x === size) return;
  if (activeSun.shadow.map) {
    activeSun.shadow.map.dispose();
    activeSun.shadow.map = null;
  }
  activeSun.shadow.mapSize.set(size, size);
}

export function applyPreset(level) {
  quality.level = level;
  const p = PRESETS[level];
  useBloom = p.bloom;
  bloomPass.enabled = p.bloom;
  applyDpr(p.dpr);
  applyShadowSize(p.shadow);
}

export function setQuality(mode) {
  quality.mode = mode;
  quality._warmup = 1.5;
  if (mode === "high") applyPreset(0);
  else if (mode === "low") applyPreset(2);
  else applyPreset(quality.level);
}

export function tickQuality(dt) {
  if (dt <= 0) return;
  quality._ema += (dt - quality._ema) * Math.min(1, dt * 2.5);
  quality.fps = 1 / Math.max(quality._ema, 0.0001);
  if (quality.mode !== "auto") return;
  if (quality._warmup > 0) {
    quality._warmup -= dt;
    return;
  }
  quality._hold += dt;
  if (quality._hold < 1.4) return;
  if (quality._ema > 1 / 49 && quality.level < 2) {
    applyPreset(quality.level + 1);
    quality._hold = 0;
    quality._warmup = 1.2;
  }
}

/* --------------------------------------------------------------------------
   resize / render
   -------------------------------------------------------------------------- */

let resizeTimer = 0;
export function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  resizeBloom();
}

window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(resize, 60);
});

resize();
applyPreset(0);

export function render() {
  if (useBloom) {
    composer.render();
  } else {
    renderer.render(scene, camera);
  }
}
