// icon = a name from ui/Icon.jsx
export const MEMORY_TYPES = [
  { id: "buffer", label: "Buffer", icon: "layers", hint: "Remembers your last few messages exactly as written." },
  { id: "summary", label: "Summary", icon: "alignLeft", hint: "Keeps a short recap of everything older." },
  { id: "entity", label: "Entity", icon: "users", hint: "Keeps a list of the people, places and projects you mention." },
  { id: "kg", label: "Knowledge graph", icon: "share", hint: "Remembers how things connect, like who works on what." },
  { id: "hybrid", label: "Hybrid", icon: "fit", hint: "All three together. Best for long chats.", recommended: true },
];

// The memory a new chat starts with. pref "auto" (the default) follows the persona's recommendation, and falls back to Hybrid when there is none.
export const FALLBACK_MEMORY = "hybrid";
export const resolveMemory = (pref, persona) =>
  MEMORY_TYPES.some((m) => m.id === pref) ? pref : MEMORY_TYPES.some((m) => m.id === persona?.default_memory) ? persona.default_memory : FALLBACK_MEMORY;

export const MEMORY_NOTE = "Applies from your next message.";

// Menu items for a memory-type picker (listbox)
export const memoryItems = (current, onPick) =>
  MEMORY_TYPES.map((m) => ({ id: m.id, label: m.label, description: m.hint, icon: m.icon, checked: m.id === current, onSelect: () => onPick(m.id) }));

// The same choices for the memory chip in the message box: a picture per type, and a tag on the recommended one
export const memoryRichItems = (current, onPick, renderIcon) =>
  MEMORY_TYPES.map((m) => ({ id: m.id, label: m.label, description: m.hint, icon: renderIcon(m.id), badge: m.recommended ? "Recommended" : undefined, checked: m.id === current, onSelect: () => onPick(m.id) }));
