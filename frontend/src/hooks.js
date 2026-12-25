import { useEffect, useRef, useState } from "react";

// Live value of a media query (re-renders when it changes).
export function useMediaQuery(query) {
  const get = () => typeof window !== "undefined" && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    if (mq.addEventListener) mq.addEventListener("change", on);
    else mq.addListener(on);
    return () => (mq.removeEventListener ? mq.removeEventListener("change", on) : mq.removeListener(on));
  }, [query]);
  return matches;
}

export const useReducedMotion = () => useMediaQuery("(prefers-reduced-motion: reduce)");

// Keeps the last non-empty value, so a message can stay on screen while it animates out.
export function useLatest(value) {
  const ref = useRef(value);
  if (value) ref.current = value;
  return value || ref.current;
}

// Skeletons that never flash. Returns true while the skeleton should be on screen:
//   - not before `loading` has lasted `delay` ms (fast loads show nothing at all),
//   - and once shown, not for less than `min` ms (no flicker when the data arrives right after).
// Callers: if (show) skeleton; else if (loading) nothing; else content (content fades in over 160ms with .fade-in).
export function useSkeleton(loading, { delay = 150, min = 300 } = {}) {
  const [show, setShow] = useState(false);
  const shownAt = useRef(0);
  useEffect(() => {
    let t;
    if (loading && !show) {
      t = setTimeout(() => {
        shownAt.current = Date.now();
        setShow(true);
      }, delay);
    } else if (!loading && show) {
      t = setTimeout(() => setShow(false), Math.max(0, min - (Date.now() - shownAt.current)));
    }
    return () => clearTimeout(t);
  }, [loading, show, delay, min]);
  return show;
}
