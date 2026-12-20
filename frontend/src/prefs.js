import { useSyncExternalStore } from "react";
import { MEMORY_TYPES } from "./memoryTypes.js";

// Appearance and default preferences, kept in this browser (localStorage "cai_prefs").
// Apply to <html>: data-accent, data-density and --font-scale. index.html applies the same keys before first paint.
export const PREFS_KEY = "cai_prefs";
export const ACCENTS = [
  { id: "persimmon", label: "Persimmon" },
  { id: "pine", label: "Pine" },
  { id: "ink", label: "Ink" },
  { id: "clay", label: "Clay" },
];
export const TEXT_MIN = 14;
export const TEXT_MAX = 18;
export const LIMIT_MIN = 1000;
export const LIMIT_MAX = 4000; // the server builds every prompt for 4,000 tokens, so a higher number would be a lie
export const LIMIT_STEP = 500;

export const DEFAULTS = {
  accent: "persimmon",
  textSize: 16, // px, 14-18; --font-scale = textSize / 16
  density: "comfortable", // comfortable | compact
  defaultPersona: "general_assistant",
  defaultMemory: "auto", // "auto" = the persona's recommended memory (Hybrid if none); or one fixed type
  v: 2, // 1 saved "buffer" for everybody, so an old value cannot be told from a real choice: version 2 starts again from "auto"
  showSteps: true, // the "how I answered" strip above each new reply
  tokenLimit: 4000, // display only: the meter and the over-limit check; the server budget stays 4,000
};

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function sanitize(raw) {
  const p = { ...DEFAULTS, ...(raw && typeof raw === "object" ? raw : {}) };
  if (!raw || raw.v !== DEFAULTS.v) p.defaultMemory = DEFAULTS.defaultMemory;
  p.v = DEFAULTS.v;
  if (!ACCENTS.some((a) => a.id === p.accent)) p.accent = DEFAULTS.accent;
  p.textSize = clamp(Math.round(Number(p.textSize)) || DEFAULTS.textSize, TEXT_MIN, TEXT_MAX);
  if (p.density !== "compact") p.density = "comfortable";
  p.tokenLimit = clamp(Math.round(Number(p.tokenLimit) / LIMIT_STEP) * LIMIT_STEP || DEFAULTS.tokenLimit, LIMIT_MIN, LIMIT_MAX);
  if (typeof p.defaultPersona !== "string") p.defaultPersona = DEFAULTS.defaultPersona;
  if (p.defaultMemory !== "auto" && !MEMORY_TYPES.some((m) => m.id === p.defaultMemory)) p.defaultMemory = DEFAULTS.defaultMemory;
  p.showSteps = p.showSteps !== false;
  return p;
}

let current = DEFAULTS;
const listeners = new Set();

export function applyPrefs(p = current) {
  const root = document.documentElement;
  if (p.accent === "persimmon") delete root.dataset.accent;
  else root.dataset.accent = p.accent;
  root.dataset.density = p.density;
  root.style.setProperty("--font-scale", String(p.textSize / 16));
}

export function loadPrefs() {
  try {
    current = sanitize(JSON.parse(localStorage.getItem(PREFS_KEY) || "null"));
  } catch {
    current = DEFAULTS;
  }
  applyPrefs(current);
  return current;
}

export function setPrefs(patch) {
  current = sanitize({ ...current, ...patch });
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(current));
  } catch { /* private mode */ }
  applyPrefs(current);
  listeners.forEach((fn) => fn());
}

export const getPrefs = () => current;
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const usePrefs = () => useSyncExternalStore(subscribe, getPrefs, getPrefs);
