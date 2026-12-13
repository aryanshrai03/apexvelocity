/* ==========================================================================
   CONTROLLER MENU NAVIGATION
   Keeps a focus cursor over the buttons of whichever screen/overlay is open,
   so a gamepad can select options instead of only triggering shortcuts.
   ========================================================================== */

const FOCUSABLE = "button, [href], input, select, textarea, [tabindex]";

export function createPadNav() {
  const nav = {
    el: null,
    container: null,
    items: [],
    index: -1,
  };

  function activeContainer() {
    const overlays = document.querySelectorAll(".overlay.is-open, .modal-overlay.is-open, [id$='Overlay'].is-open");
    if (overlays.length) return overlays[overlays.length - 1];
    return document.querySelector("#ui .screen.is-active") || document.body;
  }

  function collect(container) {
    const list = [];
    container.querySelectorAll(FOCUSABLE).forEach((el) => {
      if (el.disabled) return;
      if (el.getAttribute("aria-hidden") === "true") return;
      if (el.closest(".is-hidden, [hidden]")) return;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.pointerEvents === "none") return;
      if (el.offsetParent === null && cs.position !== "fixed") return;
      list.push(el);
    });
    return list;
  }

  function paint() {
    document.querySelectorAll(".is-pad-focus").forEach((el) => el.classList.remove("is-pad-focus"));
    const el = nav.items[nav.index];
    nav.el = el || null;
    if (!el) return;
    el.classList.add("is-pad-focus");
    el.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    if (document.activeElement !== el) el.focus?.({ preventScroll: true });
  }

  function refresh(force = false) {
    const container = activeContainer();
    if (!force && container === nav.container && nav.items.length) return;
    const items = collect(container);
    if (!items.length) return; // screen may still be fading in; retry next tick
    const containerChanged = container !== nav.container;
    nav.container = container;
    nav.items = items;
    if (containerChanged || nav.index < 0 || nav.index >= items.length) {
      nav.index = -1;
      const preferred =
        items.find((el) => el.classList.contains("btn-primary")) ||
        items.find((el) => !el.classList.contains("modal-close")) ||
        items[0];
      nav.index = items.indexOf(preferred);
    }
    paint();
  }

  /* Cheap per-frame check: only rebuild when the open screen/overlay changes. */
  nav.tick = () => {
    refresh();
  };

  nav.move = (dx, dy) => {
    refresh();
    if (!nav.items.length) return;
    const step = dy < 0 || dx < 0 ? -1 : 1;
    nav.index = nav.index < 0 ? 0 : (nav.index + step + nav.items.length) % nav.items.length;
    paint();
  };

  nav.activate = () => {
    refresh();
    const el = nav.items[nav.index];
    if (!el) return false;
    el.click();
    return true;
  };

  /* Left/right on a slider adjusts it instead of moving focus. */
  nav.adjust = (dir) => {
    refresh();
    const el = nav.items[nav.index];
    if (!el || el.tagName !== "INPUT" || el.type !== "range") return false;
    const step = Number(el.step) || 1;
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    el.value = String(Math.max(min, Math.min(max, Number(el.value) + dir * step)));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  };

  nav.clear = () => {
    document.querySelectorAll(".is-pad-focus").forEach((el) => el.classList.remove("is-pad-focus"));
    nav.items = [];
    nav.index = -1;
    nav.container = null;
    nav.el = null;
  };

  return nav;
}
