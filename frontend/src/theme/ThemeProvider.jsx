import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { applyResolvedTheme, currentTheme, instantSwitch, switchTheme, systemPrefersDark, watchSystemTheme } from "./dom.js";
import { isPreference, nextPreference, readPreference, resolveTheme, writePreference } from "./resolve.js";

const ThemeContext = createContext(null);

// theme = { preference: "light" | "dark" | "system", resolved: "light" | "dark",
//           setPreference(pref, origin?), cycle(origin?) }
// `origin` (the clicked element) is where the circular reveal starts.
export function ThemeProvider({ children }) {
  const [preference, setPreferenceState] = useState(readPreference);
  const [resolved, setResolved] = useState(currentTheme);
  const prefRef = useRef(preference);

  const setPreference = useCallback((next, origin) => {
    if (!isPreference(next) || next === prefRef.current) return;
    prefRef.current = next;
    writePreference(next);
    const target = resolveTheme(next, systemPrefersDark());
    // React state is updated inside the same callback, so the new snapshot already shows the
    // new icon / selection.
    const commit = () => {
      applyResolvedTheme(target);
      flushSync(() => {
        setPreferenceState(next);
        setResolved(target);
      });
    };
    // e.g. System -> Dark while the OS is already dark: nothing visible changes, so no reveal
    if (target === currentTheme()) commit();
    else switchTheme(commit, origin);
  }, []);

  const cycle = useCallback((origin) => setPreference(nextPreference(prefRef.current), origin), [setPreference]);

  // In "system" mode follow the OS live (no click, so no reveal: an instant switch)
  useEffect(() => {
    const follow = (dark) => {
      if (prefRef.current !== "system") return;
      const target = resolveTheme("system", dark);
      if (target === currentTheme()) return;
      instantSwitch(() => {
        applyResolvedTheme(target);
        setResolved(target);
      });
    };
    const stop = watchSystemTheme(follow);
    follow(systemPrefersDark()); // the OS may have changed between the inline script and this mount
    return stop;
  }, []);

  const value = useMemo(() => ({ preference, resolved, setPreference, cycle }), [preference, resolved, setPreference, cycle]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>");
  return ctx;
}
