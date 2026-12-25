import { describe, expect, it } from "vitest";
import { PREFERENCES, THEME_KEY, isPreference, nextPreference, readPreference, resolveTheme, writePreference } from "./resolve.js";

// A tiny in-memory localStorage
const memory = (initial = {}) => {
  const data = { ...initial };
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => void (data[k] = String(v)), data };
};
const blocked = () => ({
  getItem() {
    throw new Error("SecurityError");
  },
  setItem() {
    throw new Error("QuotaExceededError");
  },
});

describe("resolveTheme", () => {
  it("system + OS dark -> dark", () => expect(resolveTheme("system", true)).toBe("dark"));
  it("system + OS light -> light", () => expect(resolveTheme("system", false)).toBe("light"));
  it("stored 'light' overrides an OS that is dark", () => expect(resolveTheme("light", true)).toBe("light"));
  it("stored 'dark' overrides an OS that is light", () => expect(resolveTheme("dark", false)).toBe("dark"));
  it("an unknown value behaves like system", () => {
    expect(resolveTheme("sepia", true)).toBe("dark");
    expect(resolveTheme(undefined, false)).toBe("light");
  });
});

describe("readPreference / writePreference", () => {
  it("defaults to system when nothing is stored", () => expect(readPreference(memory())).toBe("system"));
  it("reads each valid value from the 'theme' key", () => {
    for (const p of PREFERENCES) expect(readPreference(memory({ [THEME_KEY]: p }))).toBe(p);
  });
  it("ignores garbage and falls back to system", () => expect(readPreference(memory({ theme: "purple" }))).toBe("system"));
  it("uses the old cai_theme key only when 'theme' is missing", () => {
    expect(readPreference(memory({ cai_theme: "dark" }))).toBe("dark");
    expect(readPreference(memory({ theme: "light", cai_theme: "dark" }))).toBe("light");
  });
  it("survives blocked storage (try/catch)", () => {
    expect(readPreference(blocked())).toBe("system");
    expect(() => writePreference("dark", blocked())).not.toThrow();
    expect(() => readPreference(null)).not.toThrow();
  });
  it("stores the preference under 'theme', including 'system'", () => {
    const s = memory();
    writePreference("system", s);
    expect(s.data.theme).toBe("system");
  });
});

describe("preference helpers", () => {
  it("cycles Light -> Dark -> System -> Light", () => {
    expect(nextPreference("light")).toBe("dark");
    expect(nextPreference("dark")).toBe("system");
    expect(nextPreference("system")).toBe("light");
  });
  it("isPreference", () => {
    expect(isPreference("dark")).toBe(true);
    expect(isPreference("auto")).toBe(false);
  });
});
