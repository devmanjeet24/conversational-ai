// icon = a name from ui/Icon.jsx
export const MEMORY_TYPES = [
  { id: "buffer", label: "Buffer", icon: "layers", hint: "Keeps your recent messages word for word" },
  { id: "summary", label: "Summary", icon: "alignLeft", hint: "Shortens older messages into a running summary" },
  { id: "entity", label: "Entity", icon: "users", hint: "Remembers the people, places and projects you mention" },
  { id: "kg", label: "Knowledge graph", icon: "share", hint: "Links facts together as relationships" },
  { id: "hybrid", label: "Hybrid", icon: "fit", hint: "Summary, entities and relationships working together" },
];

export const MEMORY_NOTE = "Applies from your next message.";

// Menu items for a memory-type picker (listbox)
export const memoryItems = (current, onPick) =>
  MEMORY_TYPES.map((m) => ({ id: m.id, label: m.label, description: m.hint, icon: m.icon, checked: m.id === current, onSelect: () => onPick(m.id) }));
