import { clamp } from "./util.js";

/* --------------------------------------------------------------------------
   Fully procedural WebAudio. No sample files, no loading, no 404s.
   -------------------------------------------------------------------------- */

function makeNoiseBuffer(ctx, seconds = 2) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = last * 3.2;
  }
  return buf;
}

export class RaceAudio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.volume = 0.8;
    this.raceActive = false;
    this.nodes = null;
    this.noiseBuffer = null;
    this._lastScreech = 0;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.comp = this.ctx.createDynamicsCompressor();
    this.comp.threshold.value = -20;
    this.comp.knee.value = 26;
    this.comp.ratio.value = 4;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.28;
    // Tame the fizzy top end that makes procedural synths fatiguing.
    this.shelf = this.ctx.createBiquadFilter();
    this.shelf.type = "highshelf";
    this.shelf.frequency.value = 5200;
    this.shelf.gain.value = -3.5;
    this.lowCut = this.ctx.createBiquadFilter();
    this.lowCut.type = "highpass";
    this.lowCut.frequency.value = 30;
    this.master.connect(this.shelf);
    this.shelf.connect(this.lowCut);
    this.lowCut.connect(this.comp);
    this.comp.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain();
    this.sfx.gain.value = 0.9;
    this.sfx.connect(this.master);
    this.noiseBuffer = makeNoiseBuffer(this.ctx, 2.5);
    this.ready = true;
  }

  setVolume(v) {
    this.volume = clamp(v, 0, 1);
    if (this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
    }
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
  }

  suspend() {
    if (this.ctx && this.ctx.state === "running") this.ctx.suspend();
  }

  /* ---------------- one-shots ---------------- */

  click(freq = 660) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.82, t + 0.05);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.055, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
    o.connect(g);
    g.connect(this.sfx);
    o.start(t);
    o.stop(t + 0.08);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 2600;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.03, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    src.connect(hp);
    hp.connect(ng);
    ng.connect(this.sfx);
    src.start(t);
    src.stop(t + 0.035);
  }

  hover() {
    this.click(1240);
  }

  back() {
    this.click(300);
  }

  toggle(on = true) {
    this.click(on ? 880 : 520);
  }

  startTone() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [392, 523.25, 659.25].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = "triangle";
      o.frequency.value = f;
      const st = t + i * 0.045;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.1, st + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.2);
      o.connect(g);
      g.connect(this.sfx);
      o.start(st);
      o.stop(st + 0.22);
    });
  }

  exhaustPop() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 0.55 + Math.random() * 0.5;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + 0.12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.sfx);
    src.start(t);
    src.stop(t + 0.15);

    const o = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(82, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.1);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.24, t + 0.006);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    o.connect(og);
    og.connect(this.sfx);
    o.start(t);
    o.stop(t + 0.14);
  }

  shift() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 1.6;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 2400;
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfx);
    src.start(t);
    src.stop(t + 0.06);
  }

  uiTick() {
    this.click(420);
  }

  beep(high = false) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = "square";
    o.frequency.value = high ? 880 : 440;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
    g.gain.setValueAtTime(0.18, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g);
    g.connect(this.sfx);
    o.start(t);
    o.stop(t + 0.3);
  }

  crash(power = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 0.8 + Math.random() * 0.5;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 900 + Math.random() * 900;
    bp.Q.value = 0.7;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(clamp(0.5 * power, 0.02, 0.7), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfx);
    src.start(t);
    src.stop(t + 0.34);

    const o = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.25);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.35 * power, t + 0.01);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(og);
    og.connect(this.sfx);
    o.start(t);
    o.stop(t + 0.36);
  }

  boost() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    src.playbackRate.value = 1.4;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(500, t);
    bp.frequency.exponentialRampToValueAtTime(3200, t + 0.5);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfx);
    src.start(t);
    src.stop(t + 0.75);
  }

  pickup() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [523.25, 784, 1046.5].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = "triangle";
      o.frequency.value = f;
      const st = t + i * 0.055;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.12, st + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.22);
      o.connect(g);
      g.connect(this.sfx);
      o.start(st);
      o.stop(st + 0.24);
    });
  }

  lap() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [659, 880].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      const st = t + i * 0.12;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.16, st + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.4);
      o.connect(g);
      g.connect(this.sfx);
      o.start(st);
      o.stop(st + 0.42);
    });
  }

  finish() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = "triangle";
      o.frequency.value = f;
      const st = t + i * 0.11;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.17, st + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.6);
      o.connect(g);
      g.connect(this.sfx);
      o.start(st);
      o.stop(st + 0.62);
    });
  }

  /* ---------------- race loop ---------------- */

  startRace() {
    if (!this.ready || this.raceActive) return;
    this.raceActive = true;
    const ctx = this.ctx;
    const nodes = {};
    nodes.mix = ctx.createGain();
    nodes.mix.gain.value = 0.55;
    nodes.mix.connect(this.master);

    // engine oscillators
    nodes.engineGain = ctx.createGain();
    nodes.engineGain.gain.value = 0.0001;
    nodes.engineFilter = ctx.createBiquadFilter();
    nodes.engineFilter.type = "lowpass";
    nodes.engineFilter.frequency.value = 900;
    nodes.engineFilter.Q.value = 1.2;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    shaper.curve = curve;
    shaper.oversample = "2x";
    nodes.engineGain.connect(nodes.engineFilter);
    nodes.engineFilter.connect(shaper);
    shaper.connect(nodes.mix);

    nodes.oscs = [];
    const specs = [
      { type: "sawtooth", gain: 0.24, detune: 0 },
      { type: "sawtooth", gain: 0.16, detune: 9 },
      { type: "square", gain: 0.07, detune: -1200 },
      { type: "sine", gain: 0.2, detune: -1200 },
    ];
    for (const s of specs) {
      const o = ctx.createOscillator();
      o.type = s.type;
      o.frequency.value = 60;
      o.detune.value = s.detune;
      const g = ctx.createGain();
      g.gain.value = s.gain;
      o.connect(g);
      g.connect(nodes.engineGain);
      o.start();
      nodes.oscs.push({ o, g });
    }

    // engine wobble LFO
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 8;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 2.5;
    lfo.connect(lfoGain);
    lfoGain.connect(nodes.oscs[0].o.frequency);
    lfo.start();
    nodes.lfo = lfo;

    // turbo whine, rises with speed
    const whine = ctx.createOscillator();
    whine.type = "sine";
    whine.frequency.value = 300;
    const whineGain = ctx.createGain();
    whineGain.gain.value = 0.0001;
    whine.connect(whineGain);
    whineGain.connect(nodes.mix);
    whine.start();
    nodes.whine = whine;
    nodes.whineGain = whineGain;

    // wind
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.value = 700;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.0001;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(nodes.mix);
    windSrc.start();
    nodes.windGain = windGain;
    nodes.windFilter = windFilter;

    // tire screech
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = this.noiseBuffer;
    tireSrc.loop = true;
    tireSrc.playbackRate.value = 1.8;
    const tireFilter = ctx.createBiquadFilter();
    tireFilter.type = "bandpass";
    tireFilter.frequency.value = 1250;
    tireFilter.Q.value = 2.6;
    const tireGain = ctx.createGain();
    tireGain.gain.value = 0.0001;
    tireSrc.connect(tireFilter);
    tireFilter.connect(tireGain);
    tireGain.connect(nodes.mix);
    tireSrc.start();
    nodes.tireGain = tireGain;

    // nitro hiss
    const nitroSrc = ctx.createBufferSource();
    nitroSrc.buffer = this.noiseBuffer;
    nitroSrc.loop = true;
    nitroSrc.playbackRate.value = 1.2;
    const nitroFilter = ctx.createBiquadFilter();
    nitroFilter.type = "highpass";
    nitroFilter.frequency.value = 1400;
    const nitroGain = ctx.createGain();
    nitroGain.gain.value = 0.0001;
    nitroSrc.connect(nitroFilter);
    nitroFilter.connect(nitroGain);
    nitroGain.connect(nodes.mix);
    nitroSrc.start();
    nodes.nitroGain = nitroGain;
    nodes.nitroFilter = nitroFilter;

    // crowd ambience
    const crowdSrc = ctx.createBufferSource();
    crowdSrc.buffer = this.noiseBuffer;
    crowdSrc.loop = true;
    crowdSrc.playbackRate.value = 0.55;
    const crowdFilter = ctx.createBiquadFilter();
    crowdFilter.type = "bandpass";
    crowdFilter.frequency.value = 550;
    crowdFilter.Q.value = 0.7;
    const crowdGain = ctx.createGain();
    crowdGain.gain.value = 0.0001;
    crowdGain.gain.setTargetAtTime(0.05, ctx.currentTime, 1.5);
    crowdSrc.connect(crowdFilter);
    crowdFilter.connect(crowdGain);
    crowdGain.connect(nodes.mix);
    crowdSrc.start();
    nodes.crowdGain = crowdGain;
    nodes.crowdFilter = crowdFilter;

    nodes.mix.gain.setTargetAtTime(0.62, ctx.currentTime, 0.4);
    nodes.engineGain.gain.setTargetAtTime(0.7, ctx.currentTime, 0.3);
    this.nodes = nodes;
  }

  update(state) {
    if (!this.raceActive || !this.nodes) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const spd = Math.abs(state.speed || 0);
    const top = state.topSpeed || 80;
    const throttle = clamp(state.throttle || 0, 0, 1);
    const nitro = clamp(state.boost || 0, 0, 1);
    const drift = clamp(state.drift || 0, 0, 1);
    const norm = clamp(spd / top, 0, 1.2);
    const gears = 6;
    const gear = Math.min(gears - 1, Math.floor(norm * gears));
    if (this.lastGear != null && gear > this.lastGear && throttle > 0.1) this.shift();
    this.lastGear = gear;
    const gearPos = (norm * gears) % 1;
    const rpm = 0.18 + gearPos * 0.82;
    const base = 44 + rpm * 118 + norm * 18;
    const n = this.nodes;
    if (n.oscs) {
      n.oscs[0].o.frequency.setTargetAtTime(base, now, 0.045);
      n.oscs[1].o.frequency.setTargetAtTime(base * 1.005, now, 0.045);
      n.oscs[2].o.frequency.setTargetAtTime(base * 0.5, now, 0.05);
      n.lfo.frequency.setTargetAtTime(6 + norm * 14, now, 0.1);
    }
    n.engineFilter.frequency.setTargetAtTime(420 + norm * 1200 + throttle * 420, now, 0.06);
    n.engineGain.gain.setTargetAtTime(0.26 + norm * 0.3 + throttle * 0.12, now, 0.08);
    n.windGain.gain.setTargetAtTime(norm * norm * 0.18 + 0.012, now, 0.15);
    n.windFilter.frequency.setTargetAtTime(380 + norm * 850, now, 0.12);
    n.tireGain.gain.setTargetAtTime(drift * (0.07 + norm * 0.1), now, 0.08);
    n.nitroGain.gain.setTargetAtTime(nitro * 0.13, now, 0.08);
    n.nitroFilter.frequency.setTargetAtTime(900 + nitro * 2600, now, 0.2);
    if (n.whine) n.whine.frequency.setTargetAtTime(220 + norm * 760, now, 0.08);
    if (n.whineGain) n.whineGain.gain.setTargetAtTime(0.006 + norm * 0.018 * throttle, now, 0.1);
    if (n.crowdGain) n.crowdGain.gain.setTargetAtTime(0.028 + norm * 0.05, now, 0.4);
    if (n.crowdFilter) n.crowdFilter.frequency.setTargetAtTime(450 + Math.sin(now * 0.4) * 90 + norm * 160, now, 0.5);
  }

  stopRace() {
    if (!this.nodes) {
      this.raceActive = false;
      return;
    }
    const nodes = this.nodes;
    const t = this.ctx.currentTime;
    try {
      nodes.mix.gain.setTargetAtTime(0.0001, t, 0.08);
    } catch (e) {}
    for (const key of Object.keys(nodes)) {
      const v = nodes[key];
      if (v && v.stop && typeof v.stop === "function") {
        try { v.stop(t + 0.35); } catch (e) {}
      }
    }
    if (nodes.oscs) for (const { o } of nodes.oscs) {
      try { o.stop(t + 0.35); } catch (e) {}
    }
    setTimeout(() => {
      if (this.nodes !== nodes) return;
      try { nodes.mix.disconnect(); } catch (e) {}
      for (const key of Object.keys(nodes)) {
        const v = nodes[key];
        if (v && v.disconnect && typeof v.disconnect === "function") {
          try { v.disconnect(); } catch (e) {}
        }
      }
      this.nodes = null;
    }, 500);
    this.raceActive = false;
    this.lastGear = null;
  }

  dispose() {
    this.stopRace();
    if (this.ctx) {
      this.ctx.close();
      this.ctx = null;
      this.ready = false;
    }
  }
}

export const audio = new RaceAudio();
