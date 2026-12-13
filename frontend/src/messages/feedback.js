import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";

// Thumbs up / down on a reply. The server keeps them (message.feedback), so they follow the account to every device.
// Older versions kept them in this browser (localStorage "fb:<message id>"): the first time such a reply is shown they are
// sent to the server and the local copy is removed.
const legacyKey = (id) => `fb:${id}`;
const readLegacy = (id) => {
  try {
    return localStorage.getItem(legacyKey(id));
  } catch {
    return null;
  }
};
const dropLegacy = (id) => {
  try {
    localStorage.removeItem(legacyKey(id));
  } catch {
    /* private mode */
  }
};

// Votes the server has not confirmed yet (message id -> "up" | "down" | null). The list is reloaded and re-drawn often, and a
// re-drawn reply must keep showing the click that is still on its way to the server.
const inFlight = new Map();

// A saved reply has a real id; a reply that is still being written ("stream") or was only shown locally has none yet
const isSaved = (id) => typeof id === "string" && !/^(tmp|local|stream|failed)/.test(id);

// message: the reply. conversationId: its chat. onError(message): called when the server could not take the vote.
export function useFeedback(message, conversationId, onError) {
  const serverValue = message.feedback ?? null;
  const shown = inFlight.has(message.id) ? inFlight.get(message.id) : serverValue;
  const [value, setValue] = useState(shown);
  const mine = useRef(0); // the newest request; an older answer must not overwrite a newer click
  const queue = useRef(Promise.resolve()); // requests go one after the other, so quick clicks reach the server in click order
  useEffect(() => setValue(inFlight.has(message.id) ? inFlight.get(message.id) : serverValue), [serverValue, message.id]);

  const send = useCallback(
    async (next, previous) => {
      const n = ++mine.current;
      inFlight.set(message.id, next);
      const run = queue.current.then(async () => {
        try {
          await api.setFeedback(conversationId, message.id, next);
          if (n === mine.current) inFlight.delete(message.id); // the server has it now
        } catch (e) {
          if (n === mine.current) {
            inFlight.delete(message.id);
            setValue(previous);
          }
          onError?.(e.message || "Could not save your rating.");
        }
      });
      queue.current = run;
      return run;
    },
    [conversationId, message.id, onError]
  );

  // Move an old browser-only vote to the server (only when the server has none yet)
  useEffect(() => {
    if (!isSaved(message.id) || !conversationId) return;
    const old = readLegacy(message.id);
    if (!old) return;
    dropLegacy(message.id);
    if (!serverValue && (old === "up" || old === "down")) {
      setValue(old);
      send(old, null);
    }
  }, [message.id, conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = useCallback(
    (next) => {
      if (!isSaved(message.id)) return; // not saved yet: the buttons are inert for that moment
      const v = value === next ? null : next;
      setValue(v);
      send(v, value);
    },
    [message.id, value, send]
  );
  return [value, set, isSaved(message.id)];
}
