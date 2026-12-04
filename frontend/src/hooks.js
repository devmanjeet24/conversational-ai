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
