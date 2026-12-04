// Motion constants for JS-driven animation. Keep in sync with tokens.css.
// Animate only transform, opacity, clip-path and grid-template-rows.
export const springs = {
  snappy: { stiffness: 420, damping: 34 },
  soft: { stiffness: 260, damping: 28 },
};
export const STAGGER_MS = 50;
export const easings = {
  out: [0.22, 1, 0.36, 1],
  inOut: [0.65, 0, 0.35, 1],
  in: [0.4, 0, 1, 1],
};
export const durations = { d1: 120, d2: 200, d3: 320, d4: 520 }; // ms

// Always check this before starting a JS animation; when true use opacity-only / no motion.
export const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
