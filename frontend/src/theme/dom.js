// DOM side of theming: apply the resolved theme, and switch with a circular reveal when possible.
import { prefersReducedMotion } from "../motion.js";
import { readPreference, resolveTheme } from "./resolve.js";

const DARK_QUERY = "(prefers-color-scheme: dark)";

export function systemPrefersDark() {
  try {
    return window.matchMedia(DARK_QUERY).matches;
  } catch {
    return false;
  }
}

// Subscribe to OS theme changes. Returns an unsubscribe function.
export function watchSystemTheme(onChange) {
  let mq;
  try {
    mq = window.matchMedia(DARK_QUERY);
  } catch {
    return () => {};
  }
  const handler = (e) => onChange(e.matches);
  if (mq.addEventListener) mq.addEventListener("change", handler);
  else mq.addListener(handler); // Safari < 14
  return () => (mq.removeEventListener ? mq.removeEventListener("change", handler) : mq.removeListener(handler));
}

export const currentTheme = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

// Read a design token at call time. Canvas drawing must use this (never cache the result across
// theme changes) and redraw when `useTheme().resolved` changes.
export const readToken = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// <meta name="theme-color"> follows the resolved theme (read from the --bg token, no hex copy here).
export function syncThemeColorMeta() {
  const bg = readToken("--bg");
  if (!bg) return;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", bg));
}

export function applyResolvedTheme(resolved) {
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  syncThemeColorMeta();
}

// Called once before React renders (the inline script in index.html has already set data-theme).
export function initTheme() {
  applyResolvedTheme(resolveTheme(readPreference(), systemPrefersDark()));
}

// ---------------------------------------------------------------------------------------------
// Switching
// ---------------------------------------------------------------------------------------------

// origin: an Element (its centre is used), {x, y} in viewport px, or nothing (viewport centre).
function originPoint(origin) {
  if (origin && typeof origin.getBoundingClientRect === "function") {
    const r = origin.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  if (origin && typeof origin.x === "number") return origin;
  return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

// Fallback: switch at once. Transitions are switched off for every element for one frame, so
// colours do not tween (the "jank" of every surface fading at a different speed).
export function instantSwitch(commit) {
  const root = document.documentElement;
  root.classList.add("theme-switching");
  commit();
  void root.offsetHeight; // force a style recalculation while transitions are off
  requestAnimationFrame(() => root.classList.remove("theme-switching"));
}

// View Transitions: the new theme is revealed as a circle growing from `origin`.
// The CSS (theme.css) reads --vt-x / --vt-y / --vt-r.
export function revealSwitch(commit, origin) {
  const root = document.documentElement;
  const { x, y } = originPoint(origin);
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.style.setProperty("--vt-x", `${x}px`);
  root.style.setProperty("--vt-y", `${y}px`);
  root.style.setProperty("--vt-r", `${r}px`);
  return document.startViewTransition(commit);
}

export const canReveal = () => typeof document.startViewTransition === "function" && !prefersReducedMotion();

export function switchTheme(commit, origin) {
  if (canReveal()) return revealSwitch(commit, origin);
  instantSwitch(commit);
  return null;
}
