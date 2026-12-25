// Motion constants for JS-driven animation. Keep in sync with tokens.css.
// Animate only transform, opacity, clip-path and grid-template-rows.
export const springs = {
  snappy: { stiffness: 420, damping: 34 },
  soft: { stiffness: 260, damping: 28 },
};
export const STAGGER_MS = 50;
export const MAX_STAGGER = 8; // never stagger more than this many items
export const easings = {
  out: [0.22, 1, 0.36, 1],
  inOut: [0.65, 0, 0.35, 1],
  in: [0.4, 0, 1, 1],
};
export const durations = { d1: 120, d2: 200, d3: 320, d4: 520 }; // ms

// ---- Reduced motion: the OS setting OR the in-app override (Settings > Reduce motion, <html data-motion="reduced">)
export const MOTION_KEY = "cai_motion"; // "reduced" | absent
export const motionOverride = () => typeof document !== "undefined" && document.documentElement.dataset.motion === "reduced";

// Always check this before starting a JS animation; when true use opacity-only / no motion.
export const prefersReducedMotion = () =>
  typeof window !== "undefined" && (motionOverride() || window.matchMedia("(prefers-reduced-motion: reduce)").matches);

export function setMotionOverride(on) {
  if (on) document.documentElement.dataset.motion = "reduced";
  else delete document.documentElement.dataset.motion;
  try {
    if (on) localStorage.setItem(MOTION_KEY, "reduced");
    else localStorage.removeItem(MOTION_KEY);
  } catch { /* private mode */ }
  window.dispatchEvent(new Event("motionchange"));
}

// Programmatic scrolls are smooth only when motion is allowed
export const scrollBehavior = (wanted = "smooth") => (prefersReducedMotion() ? "auto" : wanted);

// ---- Safety guards, started once from main.jsx
// 1. A hidden tab pauses every CSS animation (html[data-hidden]).
// 2. Infinite loops that scroll out of view pause too: any element matching LOOPS gets data-offscreen while it is not intersecting.
const LOOPS = ".skeleton, .skeleton-pulse, .breathe, .sb-dot, .stream-dot, .m-think i, .ui-spinner, .submit__spin svg";
export function initMotionGuards() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  try {
    if (localStorage.getItem(MOTION_KEY) === "reduced") root.dataset.motion = "reduced";
  } catch { /* private mode */ }
  const sync = () => (document.hidden ? (root.dataset.hidden = "") : delete root.dataset.hidden);
  document.addEventListener("visibilitychange", sync);
  sync();
  if (typeof IntersectionObserver === "undefined" || typeof MutationObserver === "undefined") return;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) delete e.target.dataset.offscreen;
      else e.target.dataset.offscreen = "";
    }
  });
  const watch = (el) => el.nodeType === 1 && el.matches?.(LOOPS) && io.observe(el);
  const scan = (node) => {
    watch(node);
    node.querySelectorAll?.(LOOPS).forEach((el) => io.observe(el));
  };
  scan(document.body);
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach(scan))).observe(document.body, { childList: true, subtree: true });
}

// will-change only for the length of an animation: wraps el.animate() and sets data-animating meanwhile
export function animateOnce(el, keyframes, options) {
  if (!el?.animate) return null;
  el.dataset.animating = "";
  const a = el.animate(keyframes, options);
  const done = () => delete el.dataset.animating;
  a.addEventListener("finish", done);
  a.addEventListener("cancel", done);
  return a;
}
