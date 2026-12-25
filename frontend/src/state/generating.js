// Global "the AI is generating a reply" flag. The chat sets it; the sidebar logo reads it.
import { useSyncExternalStore } from "react";

let generating = false;
const listeners = new Set();

export function setGenerating(value) {
  if (value === generating) return;
  generating = value;
  listeners.forEach((l) => l());
}

export const useGenerating = () =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => generating,
    () => false
  );
