import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { previewText } from "./helpers.js";

// For the "Continue" cards: the last message of each chat and how many entities its memory holds.
// Uses the same calls the app already makes (open a chat, read its memory); a few small requests, cached per chat and update time.
export function useRecentInfo(chats) {
  const [info, setInfo] = useState({});
  const cache = useRef(new Map());
  const key = chats.map((c) => `${c.id}|${c.updated_at}|${c.memory_type}`).join(",");

  useEffect(() => {
    let off = false;
    chats.forEach(async (c) => {
      const k = `${c.id}|${c.updated_at}|${c.memory_type}`;
      if (cache.current.has(k)) {
        setInfo((s) => (s[c.id] === cache.current.get(k) ? s : { ...s, [c.id]: cache.current.get(k) }));
        return;
      }
      try {
        const full = await api.getConversation(c.id);
        const last = [...(full.messages || [])].reverse().find((m) => m.content);
        let count = null;
        if (c.memory_type === "entity" || c.memory_type === "hybrid") count = (await api.entities(c.id)).length;
        else if (c.memory_type === "kg") count = ((await api.graph(c.id)).nodes || []).length;
        const value = { preview: last ? `${last.role === "user" ? "You: " : ""}${previewText(last.content)}` : "", count };
        cache.current.set(k, value);
        if (!off) setInfo((s) => ({ ...s, [c.id]: value }));
      } catch {
        /* the card just shows without a preview */
      }
    });
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return info;
}
