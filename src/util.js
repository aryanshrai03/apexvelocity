import * as THREE from "three";

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const mod = (n, m) => ((n % m) + m) % m;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const dampVec = (v, target, lambda, dt) => {
  const k = 1 - Math.exp(-lambda * dt);
  v.x += (target.x - v.x) * k;
  v.y += (target.y - v.y) * k;
  v.z += (target.z - v.z) * k;
  return v;
};
export const normAngle = (a) => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};
export const lerpAngle = (a, b, t) => a + normAngle(b - a) * t;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hexCss(n) {
  return "#" + (n >>> 0).toString(16).padStart(6, "0");
}

/* ---------------- time / numbers ---------------- */

export function fmtTime(t) {
  if (t == null || !isFinite(t) || t < 0) return "--:--.--";
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const c = Math.floor((t * 100) % 100);
  return m + ":" + String(s).padStart(2, "0") + "." + String(c).padStart(2, "0");
}

export function fmtGap(t) {
  if (t == null || !isFinite(t)) return "--";
  return "+" + t.toFixed(2);
}

export function fmtInt(n) {
  return Math.round(n).toLocaleString("en-US");
}

export function ordinal(n) {
  const s = ["TH", "ST", "ND", "RD"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/* ---------------- canvas ---------------- */

export function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

export function canvasTexture(w, h, draw, opts = {}) {
  const c = makeCanvas(w, h);
  const g = c.getContext("2d");
  draw(g, w, h);
  const tex = new THREE.CanvasTexture(c);
  const {
    srgb = true,
    wrap = true,
    repeat = null,
    anisotropy = 8,
    filter = THREE.LinearFilter,
  } = opts;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  if (repeat) tex.repeat.set(repeat[0], repeat[1]);
  tex.minFilter = filter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/* ---------------- storage ---------------- */

export function storeGet(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : raw;
  } catch (e) {
    return fallback;
  }
}
export function storeSet(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch (e) {
    /* ignore */
  }
}
export function storeNum(key, fallback = null) {
  const raw = storeGet(key, null);
  const n = parseFloat(raw);
  return isFinite(n) ? n : fallback;
}

/* ---------------- track sampling (2D, no three needed) ---------------- */

const trackCache = new Map();

function cr2(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    z:
      0.5 *
      (2 * p1.z +
        (-p0.z + p2.z) * t +
        (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
        (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
  };
}

export function sampleTrack2D(def, perSeg = 26) {
  if (trackCache.has(def.id)) return trackCache.get(def.id);
  const raw = def.points.map(([x, z]) => ({ x: x * def.scale, z: z * def.scale }));
  const n = raw.length;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const p0 = raw[(i - 1 + n) % n];
    const p1 = raw[i];
    const p2 = raw[(i + 1) % n];
    const p3 = raw[(i + 2) % n];
    for (let j = 0; j < perSeg; j++) {
      pts.push(cr2(p0, p1, p2, p3, j / perSeg));
    }
  }
  let length = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    length += Math.hypot(b.x - a.x, b.z - a.z);
  }
  const out = { points: pts, length };
  trackCache.set(def.id, out);
  return out;
}

export function trackLengthLabel(def) {
  const { length } = sampleTrack2D(def);
  return (length / 1000).toFixed(2) + " KM";
}

/* Mirrors the in-game minimap so cards and HUD share one look. */
export function drawTrackMap(canvas, def, accent = "#ff5a2b", opts = {}) {
  const g = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  g.clearRect(0, 0, W, H);
  const { points } = sampleTrack2D(def, 20);
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  const pad = opts.pad ?? Math.min(W, H) * 0.1;
  const sx = (W - pad * 2) / Math.max(maxX - minX, 1);
  const sz = (H - pad * 2) / Math.max(maxZ - minZ, 1);
  const s = Math.min(sx, sz);
  const ox = (W - (maxX - minX) * s) / 2;
  const oy = (H - (maxZ - minZ) * s) / 2;
  const tx = (p) => ox + (p.x - minX) * s;
  const ty = (p) => oy + (p.z - minZ) * s;

  g.lineJoin = "round";
  g.lineCap = "round";

  if (def.roam) {
    const x0 = ox;
    const y0 = oy;
    const w = (maxX - minX) * s;
    const h = (maxZ - minZ) * s;
    g.fillStyle = "rgba(20, 22, 28, 0.72)";
    g.fillRect(x0, y0, w, h);
    g.strokeStyle = accent;
    g.lineWidth = Math.max(1.5, W * 0.008);
    g.strokeRect(x0, y0, w, h);
    g.fillStyle = "rgba(255,255,255,.12)";
    g.fillRect(x0, y0 + h / 2 - h * 0.075, w, h * 0.15);
    g.strokeStyle = "rgba(255,255,255,.28)";
    g.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      g.beginPath();
      g.moveTo(x0 + (w / 6) * i, y0);
      g.lineTo(x0 + (w / 6) * i, y0 + h);
      g.stroke();
      g.beginPath();
      g.moveTo(x0, y0 + (h / 6) * i);
      g.lineTo(x0 + w, y0 + (h / 6) * i);
      g.stroke();
    }
    g.strokeStyle = accent;
    g.lineWidth = Math.max(1.2, W * 0.006);
    for (const [dx, dz, rr] of [
      [0.29, 0.75, 0.08],
      [0.75, 0.25, 0.1],
    ]) {
      g.beginPath();
      g.arc(x0 + w * dx, y0 + h * dz, Math.min(w, h) * rr, 0, TAU);
      g.stroke();
    }
    g.fillStyle = accent;
    g.font = '700 10px "Chakra Petch", sans-serif';
    g.textAlign = "center";
    g.fillText("FREE ROAM", x0 + w / 2, y0 + h / 2 + 3);
    return { minX, maxX, minZ, maxZ, scale: s, ox, oy, tx, ty };
  }

  const strokePath = () => {
    g.beginPath();
    g.moveTo(tx(points[0]), ty(points[0]));
    for (let i = 1; i < points.length; i++) g.lineTo(tx(points[i]), ty(points[i]));
    g.closePath();
  };

  // soft outer glow
  if (opts.glow !== false) {
    g.save();
    g.strokeStyle = accent;
    g.globalAlpha = 0.16;
    g.lineWidth = Math.max(8, W * 0.055);
    g.shadowColor = accent;
    g.shadowBlur = 20;
    strokePath();
    g.stroke();
    g.restore();
  }

  // track bed
  g.strokeStyle = opts.bed ?? "rgba(255,255,255,.17)";
  g.lineWidth = Math.max(5, W * 0.032);
  strokePath();
  g.stroke();

  // racing line
  g.strokeStyle = opts.line ?? "#f4f7ff";
  g.lineWidth = Math.max(1.4, W * 0.009);
  strokePath();
  g.stroke();

  // start line marker
  const start = points[0];
  const next = points[3] || points[1];
  const ang = Math.atan2(ty(next) - ty(start), tx(next) - tx(start));
  g.save();
  g.translate(tx(start), ty(start));
  g.rotate(ang);
  g.fillStyle = accent;
  g.shadowColor = accent;
  g.shadowBlur = 12;
  g.fillRect(-2.5, -6, 5, 12);
  g.restore();

  // sector ticks
  if (opts.sectors !== false) {
    g.fillStyle = "rgba(255,255,255,.4)";
    for (const f of [0.33, 0.66]) {
      const p = points[Math.floor(points.length * f)];
      g.beginPath();
      g.arc(tx(p), ty(p), Math.max(1.6, W * 0.009), 0, TAU);
      g.fill();
    }
  }
  return { minX, maxX, minZ, maxZ, scale: s, ox, oy, tx, ty };
}

export function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
