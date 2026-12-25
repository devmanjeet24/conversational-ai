import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";

export const MAX_FILES = 3; // the server's limit for one message
export const MAX_BYTES = 5 * 1024 * 1024;

export const sizeText = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

// The files chosen for the next message. Each one is uploaded as soon as it is picked (so the server can check it and read it),
// then travels with the message as an id.   item: { key, name, size, kind, preview, status: uploading | ready | error, id, error, truncated }
export function useAttachments() {
  const [items, setItems] = useState([]);
  const [problem, setProblem] = useState("");
  const counter = useRef(0);
  const live = useRef(items);
  live.current = items;

  useEffect(() => () => live.current.forEach((i) => i.preview && URL.revokeObjectURL(i.preview)), []);

  const patch = (key, change) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...change } : i)));

  const add = useCallback(async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setProblem("");
    const room = MAX_FILES - live.current.length;
    if (room <= 0) return setProblem(`At most ${MAX_FILES} files per message.`);
    const take = files.slice(0, room);
    if (files.length > room) setProblem(`At most ${MAX_FILES} files per message. The rest were not added.`);
    const fresh = [];
    for (const f of take) {
      if (f.size > MAX_BYTES) {
        setProblem(`"${f.name}" is larger than ${MAX_BYTES / 1024 / 1024} MB.`);
        continue;
      }
      const image = f.type.startsWith("image/");
      fresh.push({ key: `a${++counter.current}`, name: f.name, size: f.size, kind: image ? "image" : "text", preview: image ? URL.createObjectURL(f) : "", status: "uploading", file: f });
    }
    if (!fresh.length) return;
    setItems((list) => [...list, ...fresh]);
    await Promise.all(
      fresh.map(async (item) => {
        try {
          const a = await api.uploadAttachment(item.file);
          patch(item.key, { status: "ready", id: a.id, kind: a.kind, size: a.size_bytes, truncated: a.truncated, file: undefined });
        } catch (e) {
          patch(item.key, { status: "error", error: e instanceof TypeError ? "Cannot reach the server." : e.message, file: undefined });
        }
      }),
    );
  }, []);

  const remove = useCallback((key) => {
    setProblem("");
    const item = live.current.find((i) => i.key === key);
    if (!item) return;
    if (item.preview) URL.revokeObjectURL(item.preview);
    if (item.id) api.deleteAttachment(item.id).catch(() => {}); // a leftover upload expires by itself after an hour
    setItems((list) => list.filter((i) => i.key !== key));
  }, []);

  // After the message went out (or the chat changed): forget the list, keep the server copies
  const clear = useCallback(() => {
    live.current.forEach((i) => i.preview && URL.revokeObjectURL(i.preview));
    setProblem("");
    setItems([]);
  }, []);

  const ready = items.filter((i) => i.status === "ready");
  return { items, problem, add, remove, clear, ready, uploading: items.some((i) => i.status === "uploading") };
}
