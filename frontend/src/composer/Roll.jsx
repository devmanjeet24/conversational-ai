import { useEffect, useState } from "react";

// A value that rolls: the old text slides up and out while the new one slides in from below (140ms, translateY only).
export function Roll({ value }) {
  const [s, setS] = useState({ cur: value, prev: null, n: 0 });
  useEffect(() => {
    setS((x) => (x.cur === value ? x : { cur: value, prev: x.cur, n: x.n + 1 }));
  }, [value]);
  useEffect(() => {
    if (s.prev === null) return;
    const id = setTimeout(() => setS((x) => ({ ...x, prev: null })), 160);
    return () => clearTimeout(id);
  }, [s.n, s.prev]);
  return (
    <span className="roll">
      {s.prev !== null && (
        <span key={`o${s.n}`} className="roll__old" aria-hidden="true">
          {s.prev}
        </span>
      )}
      <span key={`c${s.n}`} className={s.prev !== null ? "roll__new" : undefined}>
        {s.cur}
      </span>
    </span>
  );
}
