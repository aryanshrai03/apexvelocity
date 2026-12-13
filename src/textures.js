import * as THREE from "three";
import { makeCanvas, mulberry32, TAU, clamp } from "./util.js";

const CACHE = new Map();
const cache = (key, make) => {
  if (!CACHE.has(key)) CACHE.set(key, make());
  return CACHE.get(key);
};

function toTexture(canvas, opts = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = opts.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function noise(g, w, h, rng, count, alpha, light = true) {
  for (let i = 0; i < count; i++) {
    const v = rng();
    g.fillStyle = light
      ? `rgba(255,255,255,${alpha * rng() * 0.8})`
      : `rgba(0,0,0,${alpha * rng()})`;
    const s = 1 + rng() * 2;
    g.fillRect(rng() * w, rng() * h, s, s);
    if (v > 0.995) {
      g.fillStyle = light ? "rgba(255,255,255,.35)" : "rgba(0,0,0,.4)";
      g.fillRect(rng() * w, rng() * h, 1, 4);
    }
  }
}

/* ==========================================================================
   SKIES
   ========================================================================== */

export function sunDirection(theme) {
  const az = ((theme.sky.sunAz ?? 180) * Math.PI) / 180;
  const el = ((theme.sky.sunEl ?? 25) * Math.PI) / 180;
  return new THREE.Vector3(
    Math.cos(el) * Math.cos(az),
    Math.sin(el),
    Math.cos(el) * Math.sin(az)
  );
}

export function skyTexture(theme) {
  return cache("sky:" + theme.id, () => {
    const W = 2048;
    const H = 1024;
    const c = makeCanvas(W, H);
    const g = c.getContext("2d");
    const s = theme.sky;
    const rng = mulberry32(1177 + theme.id.length * 131);
    const horizonY = H * 0.5;

    // atmosphere
    const grad = g.createLinearGradient(0, 0, 0, horizonY);
    grad.addColorStop(0, s.zenith);
    grad.addColorStop(0.36, s.high);
    grad.addColorStop(0.68, s.mid);
    grad.addColorStop(0.9, s.horizon);
    grad.addColorStop(1, s.haze);
    g.fillStyle = grad;
    g.fillRect(0, 0, W, horizonY + 2);

    // below horizon (mostly covered by terrain)
    const below = g.createLinearGradient(0, horizonY, 0, H);
    below.addColorStop(0, s.haze);
    below.addColorStop(0.18, "#b98a68");
    below.addColorStop(1, "#2a1c1a");
    g.fillStyle = below;
    g.fillRect(0, horizonY, W, H - horizonY);

    if (s.stars > 0) {
      for (let i = 0; i < 700 * s.stars; i++) {
        const x = rng() * W;
        const y = rng() * horizonY * 0.8;
        const a = 0.25 + rng() * 0.7;
        const r = rng() < 0.04 ? 2.1 : 0.8 + rng() * 0.9;
        g.fillStyle = `rgba(220,235,255,${a})`;
        g.beginPath();
        g.arc(x, y, r, 0, TAU);
        g.fill();
        if (rng() < 0.006) {
          g.strokeStyle = `rgba(220,240,255,.5)`;
          g.lineWidth = 0.8;
          g.beginPath();
          g.moveTo(x - 7, y);
          g.lineTo(x + 7, y);
          g.moveTo(x, y - 7);
          g.lineTo(x, y + 7);
          g.stroke();
        }
      }
    }

    // sun / moon
    const dir = sunDirection(theme);
    const az = Math.atan2(dir.z, dir.x);
    const u = ((az / TAU + 0.5) % 1 + 1) % 1;
    const sx = u * W;
    const sy = (0.5 - (Math.asin(clamp(dir.y, -1, 1)) / Math.PI)) * H;

    const draw = (cx) => {
      if (s.moon) {
        let halo = g.createRadialGradient(cx, sy, 6, cx, sy, 110);
        halo.addColorStop(0, "rgba(190,215,255,.55)");
        halo.addColorStop(0.3, "rgba(140,175,255,.16)");
        halo.addColorStop(1, "rgba(120,150,255,0)");
        g.fillStyle = halo;
        g.fillRect(cx - 120, sy - 120, 240, 240);

        let mg = g.createRadialGradient(cx - 8, sy - 8, 4, cx, sy, 30);
        mg.addColorStop(0, "#f4f8ff");
        mg.addColorStop(0.7, "#c8d6ee");
        mg.addColorStop(1, "#9fb0c9");
        g.fillStyle = mg;
        g.beginPath();
        g.arc(cx, sy, 27, 0, TAU);
        g.fill();
        g.fillStyle = "rgba(130,150,180,.28)";
        [[cx - 8, sy - 3, 6], [cx + 7, sy + 6, 4], [cx + 2, sy - 11, 3]].forEach(
          ([x, y, r]) => {
            g.beginPath();
            g.arc(x, y, r, 0, TAU);
            g.fill();
          }
        );
      } else {
        g.globalCompositeOperation = "lighter";
        let glow = g.createRadialGradient(cx, sy, 4, cx, sy, 420);
        glow.addColorStop(0, s.glow + "cc");
        glow.addColorStop(0.16, s.glow + "55");
        glow.addColorStop(0.5, s.glow + "18");
        glow.addColorStop(1, s.glow + "00");
        g.fillStyle = glow;
        g.fillRect(cx - 430, sy - 430, 860, 860);

        let disc = g.createRadialGradient(cx, sy, 0, cx, sy, 52);
        disc.addColorStop(0, "#ffffff");
        disc.addColorStop(0.45, s.sun);
        disc.addColorStop(1, s.glow + "00");
        g.fillStyle = disc;
        g.beginPath();
        g.arc(cx, sy, 54, 0, TAU);
        g.fill();

        g.globalCompositeOperation = "source-over";
      }
    };
    draw(sx);
    if (sx < 300) draw(sx + W);
    if (sx > W - 300) draw(sx - W);

    // clouds
    const cloudN = s.cloudCount ?? 8;
    for (let i = 0; i < cloudN; i++) {
      const cx = rng() * W;
      const cy = horizonY * (0.12 + rng() * 0.65);
      const scale = 0.35 + rng() * 0.9;
      const puffs = 5 + Math.floor(rng() * 7);
      const alpha = (s.cloudAlpha ?? 0.3) * (0.45 + rng() * 0.6);
      const drawCloud = (ox) => {
        for (let p = 0; p < puffs; p++) {
          const px = cx + ox + (rng() - 0.5) * 420 * scale;
          const py = cy + (rng() - 0.5) * 60 * scale;
          const rx = (40 + rng() * 120) * scale;
          const ry = rx * (0.22 + rng() * 0.2);
          const rg = g.createRadialGradient(px, py, 0, px, py, rx);
          rg.addColorStop(0, s.cloud + Math.floor(alpha * 255).toString(16).padStart(2, "0"));
          rg.addColorStop(0.6, s.cloud + Math.floor(alpha * 0.5 * 255).toString(16).padStart(2, "0"));
          rg.addColorStop(1, s.cloud + "00");
          g.save();
          g.translate(px, py);
          g.scale(1, ry / rx);
          g.translate(-px, -py);
          g.fillStyle = rg;
          g.beginPath();
          g.arc(px, py, rx, 0, TAU);
          g.fill();
          g.restore();
        }
      };
      drawCloud(0);
      if (cx < 420) drawCloud(W);
      if (cx > W - 420) drawCloud(-W);
    }

    // horizon haze + glow
    const haze = g.createLinearGradient(0, horizonY - 150, 0, horizonY + 30);
    haze.addColorStop(0, s.haze + "00");
    haze.addColorStop(0.55, s.haze + "30");
    haze.addColorStop(1, s.haze + "88");
    g.fillStyle = haze;
    g.fillRect(0, horizonY - 150, W, 190);

    g.globalCompositeOperation = "lighter";
    const horizonGlow = g.createLinearGradient(0, horizonY - 40, 0, horizonY + 12);
    horizonGlow.addColorStop(0, s.glow + "00");
    horizonGlow.addColorStop(1, s.glow + "26");
    g.fillStyle = horizonGlow;
    g.fillRect(0, horizonY - 40, W, 54);
    g.globalCompositeOperation = "source-over";

    // distant city band for night tracks
    if (theme.id === "city") {
      let x = 0;
      while (x < W) {
        const bw = 14 + rng() * 34;
        const bh = 20 + rng() * 110;
        g.fillStyle = "rgba(8,9,18,.9)";
        g.fillRect(x, horizonY - bh, bw, bh);
        for (let wy = horizonY - bh + 6; wy < horizonY - 4; wy += 7) {
          for (let wx = x + 3; wx < x + bw - 2; wx += 5) {
            if (rng() < 0.36) {
              g.fillStyle = rng() < 0.6 ? "rgba(255,196,120,.65)" : "rgba(120,220,255,.55)";
              g.fillRect(wx, wy, 2, 3);
            }
          }
        }
        x += bw + 3 + rng() * 8;
      }
      const cityGlow = g.createRadialGradient(W * 0.5, horizonY, 10, W * 0.5, horizonY, W * 0.45);
      cityGlow.addColorStop(0, "rgba(255,60,140,.16)");
      cityGlow.addColorStop(1, "rgba(255,60,140,0)");
      g.fillStyle = cityGlow;
      g.fillRect(0, horizonY - 260, W, 300);
    }

    const tex = toTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    return tex;
  });
}

export function studioSkyTexture() {
  return cache("sky:studio", () => {
    const W = 1024;
    const H = 512;
    const c = makeCanvas(W, H);
    const g = c.getContext("2d");
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#06070b");
    bg.addColorStop(0.48, "#141720");
    bg.addColorStop(0.55, "#1d202b");
    bg.addColorStop(0.56, "#08090d");
    bg.addColorStop(1, "#030407");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    const lights = [
      [170, 150, 250, "rgba(120,180,255,.75)"],
      [830, 130, 210, "rgba(255,150,80,.65)"],
      [510, 70, 170, "rgba(255,255,255,.7)"],
      [330, 330, 240, "rgba(60,90,160,.35)"],
    ];
    for (const [x, y, r, col] of lights) {
      const gr = g.createRadialGradient(x, y, 2, x, y, r);
      gr.addColorStop(0, col);
      gr.addColorStop(0.35, col.replace(/[\d.]+\)$/, "0.16)"));
      gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // Overhead softboxes: these give the paint crisp studio highlights.
    g.globalCompositeOperation = "lighter";
    const boxes = [
      [W * 0.5, H * 0.16, 430, 42, "rgba(255,255,255,.95)"],
      [W * 0.23, H * 0.27, 150, 34, "rgba(150,210,255,.75)"],
      [W * 0.79, H * 0.3, 170, 34, "rgba(255,170,110,.7)"],
      [W * 0.62, H * 0.42, 120, 18, "rgba(255,255,255,.5)"],
    ];
    for (const [x, y, w, h, col] of boxes) {
      g.save();
      g.shadowColor = col;
      g.shadowBlur = 42;
      g.fillStyle = col;
      g.beginPath();
      if (g.roundRect) g.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
      else g.rect(x - w / 2, y - h / 2, w, h);
      g.fill();
      g.restore();
    }
    g.globalCompositeOperation = "source-over";
    const tex = toTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    return tex;
  });
}

/* ==========================================================================
   GROUND + ROAD
   ========================================================================== */

const GROUND_BASE = {
  grass: "#33452a",
  sand: "#c39a68",
  snow: "#dde8ed",
  concrete: "#3f4250",
  salt: "#e5dfcc",
  basalt: "#221e22",
  gravel: "#4a3f3c",
  asphalt: "#34353d",
};

function makeGround(type) {
  const W = 512;
  const H = 512;
  const c = makeCanvas(W, H);
  const g = c.getContext("2d");
  const rng = mulberry32(800 + type.length * 79);
  g.fillStyle = GROUND_BASE[type] || GROUND_BASE.sand;
  g.fillRect(0, 0, W, H);

  if (type === "grass") {
    for (let i = 0; i < 900; i++) {
      const x = rng() * W;
      const y = rng() * H;
      g.strokeStyle = `rgba(${30 + rng() * 40},${60 + rng() * 60},${25 + rng() * 30},${0.25 + rng() * 0.4})`;
      g.lineWidth = 1 + rng() * 1.5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rng() - 0.5) * 5, y - 3 - rng() * 7);
      g.stroke();
    }
    for (let i = 0; i < 24; i++) {
      g.fillStyle = `rgba(60,50,30,${0.05 + rng() * 0.08})`;
      g.beginPath();
      g.ellipse(rng() * W, rng() * H, 30 + rng() * 80, 15 + rng() * 40, rng() * 3, 0, TAU);
      g.fill();
    }
  } else if (type === "sand") {
    for (let y = -20; y < H + 20; y += 12 + rng() * 14) {
      g.strokeStyle = `rgba(255,235,200,${0.04 + rng() * 0.08})`;
      g.lineWidth = 2 + rng() * 3;
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= W; x += 32) {
        g.lineTo(x, y + Math.sin((x / W) * TAU * 2 + rng()) * 5);
      }
      g.stroke();
      g.strokeStyle = `rgba(100,60,30,${0.03 + rng() * 0.05})`;
      g.beginPath();
      g.moveTo(0, y + 5);
      for (let x = 0; x <= W; x += 32) {
        g.lineTo(x, y + 5 + Math.sin((x / W) * TAU * 2) * 4);
      }
      g.stroke();
    }
    noise(g, W, H, rng, 3000, 0.14);
  } else if (type === "snow") {
    noise(g, W, H, rng, 3500, 0.22);
    for (let i = 0; i < 20; i++) {
      g.fillStyle = `rgba(175,200,220,${0.05 + rng() * 0.06})`;
      g.beginPath();
      g.ellipse(rng() * W, rng() * H, 20 + rng() * 60, 10 + rng() * 30, rng() * 3, 0, TAU);
      g.fill();
    }
  } else if (type === "concrete") {
    noise(g, W, H, rng, 2800, 0.1);
    g.strokeStyle = "rgba(0,0,0,.32)";
    g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      g.beginPath();
      g.moveTo(i * 128, 0);
      g.lineTo(i * 128, H);
      g.stroke();
      g.beginPath();
      g.moveTo(0, i * 128);
      g.lineTo(W, i * 128);
      g.stroke();
    }
    for (let i = 0; i < 10; i++) {
      g.strokeStyle = "rgba(0,0,0,.25)";
      g.lineWidth = 1;
      g.beginPath();
      let x = rng() * W;
      let y = rng() * H;
      g.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (rng() - 0.5) * 40;
        y += (rng() - 0.5) * 40;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  } else if (type === "salt") {
    noise(g, W, H, rng, 3800, 0.26);
    // wide dried polygons
    for (let i = 0; i < 14; i++) {
      const cx = rng() * W;
      const cy = rng() * H;
      const r = 40 + rng() * 110;
      g.fillStyle = rng() < 0.5 ? "rgba(255,252,240,.12)" : "rgba(160,148,120,.08)";
      g.beginPath();
      for (let k = 0; k <= 7; k++) {
        const a = (k / 7) * TAU + rng() * 0.3;
        const rr = r * (0.65 + rng() * 0.5);
        const x = cx + Math.cos(a) * rr;
        const y = cy + Math.sin(a) * rr;
        if (k === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.closePath();
      g.fill();
    }
    // crack network
    for (let i = 0; i < 34; i++) {
      g.strokeStyle = `rgba(96,86,64,${0.1 + rng() * 0.18})`;
      g.lineWidth = 0.8 + rng() * 1.4;
      g.beginPath();
      let x = rng() * W;
      let y = rng() * H;
      g.moveTo(x, y);
      for (let k = 0; k < 4 + rng() * 6; k++) {
        x += (rng() - 0.5) * 90;
        y += (rng() - 0.5) * 90;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    for (let i = 0; i < 30; i++) {
      g.fillStyle = `rgba(255,255,255,${0.05 + rng() * 0.1})`;
      g.beginPath();
      g.ellipse(rng() * W, rng() * H, 12 + rng() * 40, 8 + rng() * 24, rng() * 3, 0, TAU);
      g.fill();
    }
  } else if (type === "basalt") {
    noise(g, W, H, rng, 3200, 0.08);
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = `rgba(0,0,0,${0.35 + rng() * 0.3})`;
      g.lineWidth = 1 + rng() * 2.5;
      g.beginPath();
      let x = rng() * W;
      let y = rng() * H;
      g.moveTo(x, y);
      for (let k = 0; k < 7; k++) {
        x += (rng() - 0.5) * 70;
        y += (rng() - 0.5) * 70;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    for (let i = 0; i < 8; i++) {
      g.strokeStyle = `rgba(255,80,20,${0.1 + rng() * 0.25})`;
      g.lineWidth = 1 + rng() * 2;
      g.beginPath();
      let x = rng() * W;
      let y = rng() * H;
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += (rng() - 0.5) * 55;
        y += (rng() - 0.5) * 55;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  } else if (type === "gravel") {
    for (let i = 0; i < 7000; i++) {
      const v = 60 + rng() * 80;
      g.fillStyle = `rgba(${v},${v * 0.86},${v * 0.78},${0.3 + rng() * 0.6})`;
      const s = 1 + rng() * 3.5;
      g.fillRect(rng() * W, rng() * H, s, s);
    }
  } else {
    noise(g, W, H, rng, 3000, 0.12);
  }

  const tex = toTexture(c);
  tex.repeat.set(1, 1);
  return tex;
}

export function groundTexture(type) {
  return cache("ground:" + type, () => makeGround(type));
}

export function roadTexture(theme) {
  return cache("road:" + theme.id, () => {
    const W = 1024;
    const H = 1024;
    const c = makeCanvas(W, H);
    const g = c.getContext("2d");
    const rng = mulberry32(2000 + theme.id.length * 17);
    g.fillStyle = "#34353c";
    g.fillRect(0, 0, W, H);

    // broad tonal patches
    for (let i = 0; i < 40; i++) {
      g.fillStyle = rng() < 0.5 ? "rgba(0,0,0,.05)" : "rgba(255,255,255,.025)";
      g.beginPath();
      g.ellipse(rng() * W, rng() * H, 40 + rng() * 180, 30 + rng() * 120, rng() * 3, 0, TAU);
      g.fill();
    }

    // aggregate
    for (let i = 0; i < 14000; i++) {
      const v = rng();
      g.fillStyle =
        v < 0.5
          ? `rgba(0,0,0,${0.08 + rng() * 0.3})`
          : `rgba(255,255,255,${0.03 + rng() * 0.15})`;
      const s = 1 + rng() * 2.4;
      g.fillRect(rng() * W, rng() * H, s, s);
    }

    // tire wear bands (u = across the track)
    for (const u of [0.3, 0.7]) {
      const gr = g.createLinearGradient((u - 0.11) * W, 0, (u + 0.11) * W, 0);
      gr.addColorStop(0, "rgba(0,0,0,0)");
      gr.addColorStop(0.4, "rgba(0,0,0,.13)");
      gr.addColorStop(0.6, "rgba(0,0,0,.16)");
      gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr;
      g.fillRect((u - 0.11) * W, 0, 0.22 * W, H);
    }

    // seams and cracks
    for (let i = 0; i < 14; i++) {
      g.strokeStyle = `rgba(0,0,0,${0.18 + rng() * 0.2})`;
      g.lineWidth = 0.8 + rng();
      g.beginPath();
      let x = rng() * W;
      let y = rng() * H;
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (rng() - 0.5) * 45;
        y += (rng() - 0.5) * 55;
        g.lineTo(x, y);
      }
      g.stroke();
    }

    // faint white paint flecks to sell scale
    for (let i = 0; i < 300; i++) {
      g.fillStyle = `rgba(230,230,220,${0.03 + rng() * 0.1})`;
      g.fillRect(rng() * W, rng() * H, 1 + rng(), 1 + rng());
    }

    const tex = toTexture(c);
    tex.repeat.set(1, 1);
    return tex;
  });
}

/* ==========================================================================
   PROPS + DECALS
   ========================================================================== */

export function crowdTexture(accent) {
  return cache("crowd:" + accent, () => {
    const W = 1024;
    const H = 256;
    const c = makeCanvas(W, H);
    const g = c.getContext("2d");
    const rng = mulberry32(4242);
    g.fillStyle = "#17161c";
    g.fillRect(0, 0, W, H);
    const colors = ["#e8e2d6", "#d94f3d", "#4c86c9", "#e0b34a", "#68a35c", "#9a6cc4", accent, "#3c3c46"];
    for (let row = 0; row < 7; row++) {
      for (let i = 0; i < 150; i++) {
        const x = rng() * W;
        const y = 18 + row * 32 + rng() * 8;
        const s = 5 + rng() * 7;
        g.fillStyle = colors[Math.floor(rng() * colors.length)];
        g.globalAlpha = 0.55 + rng() * 0.45;
        g.beginPath();
        g.ellipse(x, y, s * 0.6, s * 0.9, 0, 0, TAU);
        g.fill();
        if (rng() < 0.12) {
          g.fillStyle = "rgba(255,255,240,.9)";
          g.beginPath();
          g.arc(x, y - 2, 1.6 + rng() * 2, 0, TAU);
          g.fill();
        }
      }
      g.fillStyle = "rgba(0,0,0,.25)";
      g.fillRect(0, row * 32 + 28, W, 5);
    }
    g.globalAlpha = 1;
    return toTexture(c);
  });
}

export function windowsTexture(variant = 0) {
  return cache("windows:" + variant, () => {
    const W = 256;
    const H = 512;
    const c = makeCanvas(W, H);
    const g = c.getContext("2d");
    const rng = mulberry32(900 + variant * 31);
    g.fillStyle = "#06070b";
    g.fillRect(0, 0, W, H);
    const cols = 10;
    const rows = 26;
    const cw = W / cols;
    const ch = H / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const on = rng() < 0.46 + variant * 0.07;
        if (!on) {
          g.fillStyle = "rgba(30,34,46,.65)";
        } else {
          const warm = rng() < 0.6;
          const a = 0.45 + rng() * 0.55;
          g.fillStyle = warm
            ? `rgba(255,${170 + rng() * 60},${90 + rng() * 60},${a})`
            : `rgba(${110 + rng() * 60},${200 + rng() * 40},255,${a})`;
        }
        g.fillRect(x * cw + 3, y * ch + 4, cw - 6, ch - 8);
      }
    }
    return toTexture(c);
  });
}

export function glowTexture() {
  return cache("glow", () => {
    const S = 256;
    const c = makeCanvas(S, S);
    const g = c.getContext("2d");
    const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.2, "rgba(255,255,255,.8)");
    gr.addColorStop(0.5, "rgba(255,255,255,.22)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
    return toTexture(c);
  });
}

export function flameTexture() {
  return cache("flame", () => {
    const W = 128;
    const H = 512;
    const c = makeCanvas(W, H);
    const g = c.getContext("2d");
    const gr = g.createLinearGradient(0, H, 0, 0);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.08, "rgba(210,250,255,.95)");
    gr.addColorStop(0.26, "rgba(90,210,255,.8)");
    gr.addColorStop(0.55, "rgba(40,90,255,.36)");
    gr.addColorStop(0.8, "rgba(20,30,160,.08)");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    // ragged core
    const core = g.createLinearGradient(0, H, 0, 0);
    core.addColorStop(0, "rgba(255,255,255,1)");
    core.addColorStop(0.35, "rgba(255,255,255,.5)");
    core.addColorStop(0.7, "rgba(255,255,255,0)");
    g.fillStyle = core;
    g.beginPath();
    g.moveTo(W * 0.36, H);
    g.quadraticCurveTo(W * 0.18, H * 0.55, W * 0.44, H * 0.12);
    g.quadraticCurveTo(W * 0.58, H * 0.45, W * 0.64, H);
    g.closePath();
    g.fill();
    return toTexture(c);
  });
}

export function chevronTexture(accent = "#4ce3ff") {
  return cache("chevron:" + accent, () => {
    const W = 256;
    const H = 512;
    const c = makeCanvas(W, H);
    const g = c.getContext("2d");
    g.clearRect(0, 0, W, H);
    for (let i = 0; i < 3; i++) {
      const y = 110 + i * 120;
      g.strokeStyle = accent;
      g.globalAlpha = 0.95 - i * 0.18;
      g.lineWidth = 26;
      g.lineCap = "round";
      g.lineJoin = "round";
      g.shadowColor = accent;
      g.shadowBlur = 30;
      g.beginPath();
      g.moveTo(38, y + 70);
      g.lineTo(W / 2, y);
      g.lineTo(W - 38, y + 70);
      g.stroke();
    }
    g.globalAlpha = 1;
    return toTexture(c);
  });
}

export function checkerTexture() {
  return cache("checker", () => {
    const W = 512;
    const H = 128;
    const c = makeCanvas(W, H);
    const g = c.getContext("2d");
    const s = 32;
    for (let y = 0; y < H / s; y++) {
      for (let x = 0; x < W / s; x++) {
        g.fillStyle = (x + y) % 2 === 0 ? "#e9e5d9" : "#15151b";
        g.fillRect(x * s, y * s, s, s);
      }
    }
    return toTexture(c);
  });
}

export function bannerTexture({
  text = "APEX",
  sub = "",
  bg = "#101018",
  fg = "#ffffff",
  accent = "#ff5a2b",
  key = null,
} = {}) {
  const k = "banner:" + (key || text + sub + bg + fg + accent);
  return cache(k, () => {
    const W = 1024;
    const H = 256;
    const c = makeCanvas(W, H);
    const g = c.getContext("2d");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    // diagonal accent band
    g.save();
    g.globalAlpha = 0.16;
    g.fillStyle = accent;
    for (let x = -H; x < W + H; x += 92) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + 42, 0);
      g.lineTo(x + 42 - H, H);
      g.lineTo(x - H, H);
      g.closePath();
      g.fill();
    }
    g.restore();

    g.fillStyle = accent;
    g.fillRect(0, H - 14, W, 14);

    g.fillStyle = fg;
    g.font = '800 108px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text.toUpperCase(), W / 2, H / 2 - 10);

    if (sub) {
      g.fillStyle = accent;
      g.font = '600 30px "Chakra Petch", sans-serif';
      g.fillText(sub.toUpperCase(), W / 2, H - 44);
    }

    // corner screws
    g.fillStyle = "rgba(255,255,255,.22)";
    for (const [x, y] of [[18, 18], [W - 18, 18], [18, H - 26], [W - 18, H - 26]]) {
      g.beginPath();
      g.arc(x, y, 5, 0, TAU);
      g.fill();
    }
    return toTexture(c);
  });
}

export function numberTexture(num, accent = "#ff5a2b") {
  return cache("num:" + num + accent, () => {
    const S = 256;
    const c = makeCanvas(S, S);
    const g = c.getContext("2d");
    g.clearRect(0, 0, S, S);
    g.fillStyle = "rgba(10,12,18,.9)";
    g.beginPath();
    g.arc(S / 2, S / 2, S * 0.47, 0, TAU);
    g.fill();
    g.strokeStyle = accent;
    g.lineWidth = 10;
    g.beginPath();
    g.arc(S / 2, S / 2, S * 0.44, 0, TAU);
    g.stroke();
    g.fillStyle = "#f5f7ff";
    g.font = '800 130px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(num, S / 2, S / 2 + 6);
    return toTexture(c);
  });
}

export function headlightTexture() {
  return cache("headlight", () => {
    const S = 256;
    const c = makeCanvas(S, S);
    const g = c.getContext("2d");
    const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    gr.addColorStop(0, "rgba(255,244,210,.85)");
    gr.addColorStop(0.25, "rgba(255,225,170,.35)");
    gr.addColorStop(0.6, "rgba(255,210,150,.08)");
    gr.addColorStop(1, "rgba(255,210,150,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
    return toTexture(c);
  });
}

export function smokeTexture() {
  return cache("smoke", () => {
    const S = 256;
    const c = makeCanvas(S, S);
    const g = c.getContext("2d");
    const rng = mulberry32(66);
    for (let i = 0; i < 26; i++) {
      const x = S * 0.5 + (rng() - 0.5) * S * 0.5;
      const y = S * 0.5 + (rng() - 0.5) * S * 0.5;
      const r = S * (0.12 + rng() * 0.25);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, "rgba(255,255,255,.16)");
      gr.addColorStop(0.5, "rgba(255,255,255,.06)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    return toTexture(c);
  });
}

export function debrisTexture() {
  return cache("debris", () => {
    const S = 64;
    const c = makeCanvas(S, S);
    const g = c.getContext("2d");
    g.fillStyle = "rgba(255,255,255,.95)";
    g.beginPath();
    g.moveTo(32, 4);
    g.lineTo(60, 32);
    g.lineTo(32, 60);
    g.lineTo(4, 32);
    g.closePath();
    g.fill();
    return toTexture(c);
  });
}
