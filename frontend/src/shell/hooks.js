import { useCallback, useEffect, useRef, useState } from "react";
export { useMediaQuery, useReducedMotion } from "../hooks.js";

const read = (key) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* blocked storage: the layout still works for this session */
  }
};

// A boolean kept in localStorage ("1" / "0").
export function usePersistedFlag(key, initial) {
  const [value, setValue] = useState(() => {
    const v = read(key);
    return v === "1" ? true : v === "0" ? false : initial;
  });
  useEffect(() => write(key, value ? "1" : "0"), [key, value]);
  return [value, setValue];
}

// A panel width in px: clamped to [min, max], persisted, resettable to its default.
export function usePanelSize(key, def, min, max) {
  const clamp = useCallback((n) => Math.min(max, Math.max(min, Math.round(n))), [min, max]);
  const [size, setSizeState] = useState(() => {
    const n = parseInt(read(key), 10);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
  });
  useEffect(() => write(key, String(size)), [key, size]);
  const setSize = useCallback((n) => setSizeState(clamp(typeof n === "function" ? n(size) : n)), [clamp, size]);
  const reset = useCallback(() => setSizeState(def), [def]);
  return { size, setSize, reset, min, max, def };
}

// Cmd (macOS) or Ctrl (elsewhere) + key.
export function useKeyboardShortcut(key, handler, { enabled = true, shift = false } = {}) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!enabled) return;
    const on = (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey !== shift) return;
      if (e.key.toLowerCase() !== key.toLowerCase()) return;
      e.preventDefault();
      ref.current(e);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [key, enabled, shift]);
}

// Safari does not focus a button on click, so document.activeElement is <body> when a drawer / dialog opens from a mouse click.
// Remember the last pressed control so focus can still return to it.
let lastPressed = null;
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", (e) => { lastPressed = e.target instanceof Element ? e.target.closest("button, a[href], [tabindex]") : null; }, true);
  document.addEventListener("keydown", () => { lastPressed = null; }, true);
}

export const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const focusables = (root) =>
  [...root.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest("[inert]") && el.getClientRects().length > 0);

// Focus trap for a drawer / sheet: moves focus in, keeps Tab inside, Esc closes, returns focus to the opener.
export function useFocusTrap(ref, active, onEscape, paused) {
  const esc = useRef(onEscape);
  esc.current = onEscape;
  const pausedRef = useRef(paused);
  pausedRef.current = paused; // () => true while a nested dialog owns the keyboard
  useEffect(() => {
    const root = ref.current;
    if (!active || !root) return;
    const a = document.activeElement;
    const opener = a && a !== document.body && !a.matches?.('main, [tabindex="-1"]:not(input, textarea, select)') ? a : lastPressed || a;
    const raf = requestAnimationFrame(() => {
      const first = focusables(root)[0];
      (first || root).focus({ preventScroll: true });
    });
    const onKey = (e) => {
      if (pausedRef.current?.()) return;
      if (e.key === "Escape") {
        e.preventDefault();
        esc.current?.();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables(root);
      if (!items.length) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (!root.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
      // After the page behind is no longer inert (that cleanup runs just after this one)
      if (opener && opener.isConnected && typeof opener.focus === "function") requestAnimationFrame(() => opener.focus({ preventScroll: true }));
    };
  }, [ref, active]);
}

// Marks elements inert + aria-hidden while `active` (the page behind a drawer / sheet).
export function useInertWhile(refs, active) {
  useEffect(() => {
    if (!active) return;
    const els = refs.map((r) => r.current).filter(Boolean);
    els.forEach((el) => {
      el.setAttribute("inert", "");
      el.setAttribute("aria-hidden", "true");
    });
    return () => els.forEach((el) => {
      el.removeAttribute("inert");
      el.removeAttribute("aria-hidden");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
}

// Swipe-to-close for a drawer (side "left") or sheet (side "right"). The panel follows the finger
// (CSS var --drag), then snaps open or closed by distance and velocity.
export function useSwipeToClose(ref, { side, enabled, onClose }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const sign = side === "left" ? -1 : 1; // direction of "closing"
    let st = null;
    let dragging = false;
    let swallowClick = false;
    const root = () => el.parentElement;
    const clearVars = () => {
      el.style.removeProperty("--drag");
      root()?.style.removeProperty("--drag-p");
      el.classList.remove("is-dragging");
    };

    const down = (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      st = { id: e.pointerId, x: e.clientX, y: e.clientY, samples: [{ x: e.clientX, t: performance.now() }], w: el.getBoundingClientRect().width };
    };
    const move = (e) => {
      if (!st || e.pointerId !== st.id) return;
      const dx = e.clientX - st.x;
      const dy = e.clientY - st.y;
      if (!dragging) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          st = null;
          return;
        }
        if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) * 1.2 || Math.sign(dx) !== sign) return;
        dragging = true;
        el.setPointerCapture?.(e.pointerId);
        el.classList.add("is-dragging");
      }
      const off = sign < 0 ? Math.max(-st.w, Math.min(0, dx)) : Math.min(st.w, Math.max(0, dx));
      el.style.setProperty("--drag", `${off}px`);
      root()?.style.setProperty("--drag-p", String(1 - Math.abs(off) / st.w));
      const now = performance.now();
      st.samples.push({ x: e.clientX, t: now });
      st.samples = st.samples.filter((s) => now - s.t < 120);
    };
    const up = (e) => {
      if (!st || e.pointerId !== st.id) return;
      const s = st;
      st = null;
      if (!dragging) return;
      dragging = false;
      swallowClick = true;
      setTimeout(() => (swallowClick = false), 0);
      const dx = e.clientX - s.x;
      const first = s.samples[0];
      const v = first && e.timeStamp !== undefined ? (e.clientX - first.x) / Math.max(1, performance.now() - first.t) : 0; // px/ms
      const towardClose = sign * v;
      const shouldClose = Math.abs(dx) > s.w * 0.35 || towardClose > 0.5;
      clearVars();
      if (shouldClose) close.current?.();
    };
    const swallow = (e) => {
      if (swallowClick) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("click", swallow, true);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("click", swallow, true);
      clearVars();
    };
  }, [ref, side, enabled]);
}

// Keeps --app-h (and --vv-top) in step with the VISUAL viewport, so on iOS the composer rides above the
// on-screen keyboard. Skipped while the user pinch-zooms.
export function useVisualViewport() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const apply = () => {
      if (vv.scale > 1.01) return;
      root.style.setProperty("--app-h", `${Math.round(vv.height)}px`);
      root.style.setProperty("--vv-top", `${Math.round(vv.offsetTop)}px`);
    };
    apply();
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    return () => {
      vv.removeEventListener("resize", apply);
      vv.removeEventListener("scroll", apply);
      root.style.removeProperty("--app-h");
      root.style.removeProperty("--vv-top");
    };
  }, []);
}

export function useWindowWidth() {
  const [w, setW] = useState(() => (typeof window === "undefined" ? 1440 : window.innerWidth));
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return w;
}
