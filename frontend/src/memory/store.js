// A tiny shared store for the Memory panel, the message list and the graph:
//  - entities (so chat messages can underline the names the memory knows)
//  - hoveredKey (the lower-cased name under the pointer; hovering a name in the chat, a row, or a node lights up the other two)
//  - hiddenTypes (the type filter chips, shared by the Entities list and the graph legend)
//  - graphKeys (names that exist as graph nodes: "Show in graph" only appears for those)
//  - focus / tabRequest (a request to open the Graph tab on a node)
import { useSyncExternalStore } from "react";
import { norm } from "./helpers.js";

let snap = { entities: [], names: "", byKey: new Map(), hoveredKey: null, hiddenTypes: new Set(), graphKeys: new Set(), focus: null, tabRequest: null };
const listeners = new Set();
const emit = (patch) => {
  snap = { ...snap, ...patch };
  listeners.forEach((l) => l());
};

export const memoryStore = {
  get: () => snap,
  setEntities(list) {
    const byKey = new Map(list.map((e) => [norm(e.name), e]));
    // Longest names first, so "New York" wins over "New"; ignore one-letter names
    const names = [...byKey.keys()].filter((k) => k.length > 1).sort((a, b) => b.length - a.length).join("\u0001");
    emit({ entities: list, byKey, names });
  },
  setGraphKeys(keys) {
    emit({ graphKeys: new Set(keys) });
  },
  hover(key) {
    if (snap.hoveredKey !== key) emit({ hoveredKey: key });
  },
  toggleType(type) {
    const next = new Set(snap.hiddenTypes);
    if (next.has(type)) next.delete(type);
    else next.add(type);
    emit({ hiddenTypes: next });
  },
  showInGraph(name) {
    emit({ focus: { key: norm(name), n: (snap.focus?.n || 0) + 1 }, tabRequest: { tab: "graph", n: (snap.tabRequest?.n || 0) + 1 } });
  },
  reset() {
    emit({ entities: [], names: "", byKey: new Map(), hoveredKey: null, hiddenTypes: new Set(), graphKeys: new Set(), focus: null, tabRequest: null });
  },
};

const subscribe = (cb) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
// selector must return a primitive or a value that only changes when the data does
export const useMemoryStore = (selector) => useSyncExternalStore(subscribe, () => selector(snap), () => selector(snap));
