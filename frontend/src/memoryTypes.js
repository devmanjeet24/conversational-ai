// icon = a name from ui/Icon.jsx
export const MEMORY_TYPES = [
  { id: "buffer", label: "Buffer", icon: "layers", hint: "Remembers your last few messages exactly as written." },
  { id: "summary", label: "Summary", icon: "alignLeft", hint: "Keeps a short recap of everything older." },
  { id: "entity", label: "Entity", icon: "users", hint: "Keeps a list of the people, places and projects you mention." },
  { id: "kg", label: "Knowledge graph", icon: "share", hint: "Remembers how things connect, like who works on what." },
  { id: "hybrid", label: "Hybrid", icon: "fit", hint: "All three together. Best for long chats.", recommended: true },
];

export const MEMORY_NOTE = "Applies from your next message.";

// Menu items for a memory-type picker (listbox)
export const memoryItems = (current, onPick) =>
  MEMORY_TYPES.map((m) => ({ id: m.id, label: m.label, description: m.hint, icon: m.icon, checked: m.id === current, onSelect: () => onPick(m.id) }));

// The same choices for the memory chip in the message box: a picture per type, and a tag on the recommended one
export const memoryRichItems = (current, onPick, renderIcon) =>
  MEMORY_TYPES.map((m) => ({ id: m.id, label: m.label, description: m.hint, icon: renderIcon(m.id), badge: m.recommended ? "Recommended" : undefined, checked: m.id === current, onSelect: () => onPick(m.id) }));
