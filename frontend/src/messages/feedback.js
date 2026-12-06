import { useCallback, useState } from "react";

// Thumbs up / down are kept in this browser (the backend has no feedback endpoint): localStorage, one key per message.
const key = (id) => `fb:${id}`;
const read = (id) => {
  try {
    return localStorage.getItem(key(id));
  } catch {
    return null;
  }
};

export function useFeedback(id) {
  const [value, setValue] = useState(() => read(id));
  const set = useCallback(
    (next) => {
      setValue((cur) => {
        const v = cur === next ? null : next;
        try {
          if (v) localStorage.setItem(key(id), v);
          else localStorage.removeItem(key(id));
        } catch {
          /* private mode: keep it in memory only */
        }
        return v;
      });
    },
    [id]
  );
  return [value, set];
}
