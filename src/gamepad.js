/* ==========================================================================
   XBOX CONTROLLER SUPPORT
   Gamepad API with the "standard" mapping (which is what Xbox pads report
   in Chrome/Edge). Left stick steers with a radial deadzone and a response
   curve, triggers are analog, face buttons handle nitro/drift.
   ========================================================================== */

const STICK_DEAD = 0.16;
const STICK_CURVE = 1.2;
const TRIGGER_DEAD = 0.06;

const BTN = {
  a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7,
  back: 8, start: 9, ls: 10, rs: 11,
  up: 12, down: 13, left: 14, right: 15,
};

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/* Radial-style deadzone on a single axis: no output inside the deadzone,
   then rescaled so movement ramps from 0 at its edge, not from `dead`. */
export function axisDead(v, dead = STICK_DEAD, curve = STICK_CURVE) {
  const mag = Math.abs(v);
  if (mag <= dead) return 0;
  const scaled = Math.min((mag - dead) / (1 - dead), 1);
  return Math.sign(v) * Math.pow(scaled, curve);
}

function triggerDead(v) {
  if (!(v > TRIGGER_DEAD)) return 0;
  return Math.min((v - TRIGGER_DEAD) / (1 - TRIGGER_DEAD), 1);
}

export function createGamepad() {
  const api = {
    connected: false,
    id: "",
    onConnect: null, // (connected, id) => void
  };

  let index = -1;
  let prev = {};
  let held = {};
  let edges = {};
  let rumbleAt = 0;

  const list = () => (navigator.getGamepads ? navigator.getGamepads() : []);

  function pad() {
    if (index < 0) return null;
    const p = list()[index];
    return p && p.connected ? p : null;
  }

  function scan() {
    if (!pad()) {
      index = -1;
      const all = list();
      for (let i = 0; i < all.length; i++) {
        if (all[i] && all[i].connected) { index = i; break; }
      }
    }
    const p = pad();
    const was = api.connected;
    api.connected = !!p;
    api.id = p ? p.id : "";
    if (was !== api.connected && api.onConnect) api.onConnect(api.connected, api.id);
  }

  /* Sample once per frame; edges are one-shot reads. */
  api.poll = () => {
    scan();
    const p = pad();
    const next = {};
    if (p) {
      const b = p.buttons || [];
      for (const k in BTN) {
        const btn = b[BTN[k]];
        next[k] = !!(btn && (btn.pressed || btn.value > 0.5));
      }
    }
    edges = {};
    for (const k in next) edges[k] = next[k] && !prev[k];
    held = next;
    prev = next;
  };

  api.edge = (name) => {
    if (!edges[name]) return false;
    edges[name] = false;
    return true;
  };

  api.held = (name) => !!held[name];

  /* Deadzoned left stick for menu navigation / steering. */
  api.stick = () => {
    const p = pad();
    if (!p) return { x: 0, y: 0 };
    const ax = p.axes || [];
    return { x: axisDead(ax[0] || 0), y: axisDead(ax[1] || 0) };
  };

  /* Continuous driving input, merged with keyboard/touch in main.js. */
  api.actions = () => {
    const p = pad();
    if (!p) return { throttle: 0, brake: 0, steer: 0, nitro: false, handbrake: false };
    const b = p.buttons || [];
    const ax = p.axes || [];
    const stick = axisDead(ax[0] || 0);
    const steer = Math.max(-1, Math.min(1, -stick + (held.left ? 1 : 0) - (held.right ? 1 : 0)));
    const rt = b[BTN.rt] ? triggerDead(b[BTN.rt].value) : 0;
    const lt = b[BTN.lt] ? triggerDead(b[BTN.lt].value) : 0;
    return {
      throttle: Math.max(rt, held.a ? 1 : 0),
      brake: Math.max(lt, held.x ? 1 : 0),
      steer,
      nitro: held.y || held.lb,
      handbrake: held.b || held.rb,
    };
  };

  api.rumble = (strong, weak, ms = 90) => {
    const p = pad();
    if (!p || !p.vibrationActuator) return;
    const now = performance.now();
    if (now - rumbleAt < 70) return;
    rumbleAt = now;
    try {
      p.vibrationActuator.playEffect("dual-rumble", {
        duration: ms,
        strongMagnitude: clamp01(strong),
        weakMagnitude: clamp01(weak),
      });
    } catch (e) {
      /* rumble not supported on this browser/pad */
    }
  };

  window.addEventListener("gamepadconnected", (e) => {
    if (index < 0) index = e.gamepad.index;
    scan();
  });
  window.addEventListener("gamepaddisconnected", (e) => {
    if (e.gamepad.index === index) index = -1;
    scan();
  });

  return api;
}
