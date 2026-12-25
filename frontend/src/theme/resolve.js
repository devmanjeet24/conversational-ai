// Pure theme logic (no DOM). Unit-tested in resolve.test.js.
//   preference = what the user picked: "light" | "dark" | "system"
//   resolved   = what is actually shown: "light" | "dark"
export const THEME_KEY = "theme";
const LEGACY_KEY = "cai_theme"; // the old two-way setting: still honoured if it is all we find
export const PREFERENCES = ["light", "dark", "system"];

export const isPreference = (v) => PREFERENCES.includes(v);

// A manual choice always wins over the OS. "system" follows the OS.
export function resolveTheme(preference, systemDark) {
  if (preference === "light" || preference === "dark") return preference;
  return systemDark ? "dark" : "light";
}

// Quick toggle order: Light -> Dark -> System -> Light
export const nextPreference = (p) => PREFERENCES[(PREFERENCES.indexOf(p) + 1) % PREFERENCES.length];

function safeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readPreference(storage = safeStorage()) {
  try {
    const v = storage?.getItem(THEME_KEY);
    if (isPreference(v)) return v;
    const legacy = storage?.getItem(LEGACY_KEY);
    if (legacy === "light" || legacy === "dark") return legacy;
  } catch {
    /* storage blocked: fall through to "system" */
  }
  return "system";
}

export function writePreference(preference, storage = safeStorage()) {
  try {
    storage?.setItem(THEME_KEY, preference);
  } catch {
    /* storage blocked or full: the choice still applies for this session */
  }
}
