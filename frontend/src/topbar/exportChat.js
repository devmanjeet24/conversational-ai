// Turns the backend's export (JSON) into a downloadable file in one of three formats.
export const EXPORT_FORMATS = [
  { id: "md", label: "Markdown", icon: "fileText", ext: "md", mime: "text/markdown" },
  { id: "json", label: "JSON", icon: "braces", ext: "json", mime: "application/json" },
  { id: "txt", label: "Plain text", icon: "alignLeft", ext: "txt", mime: "text/plain" },
];

const who = (m, persona) => (m.role === "user" ? "You" : persona || "Assistant");

export function toMarkdown(data) {
  const meta = data.export_metadata || {};
  const lines = [`# ${meta.title || "Conversation"}`, "", `_${[meta.persona, meta.memory_type && `${meta.memory_type} memory`, meta.exported_at && meta.exported_at.slice(0, 10)].filter(Boolean).join(" · ")}_`, ""];
  for (const m of data.transcript || []) lines.push(`## ${who(m, meta.persona)}`, "", m.content, "");
  return lines.join("\n");
}

export function toText(data) {
  const meta = data.export_metadata || {};
  const lines = [meta.title || "Conversation", ""];
  for (const m of data.transcript || []) lines.push(`${who(m, meta.persona)}: ${m.content}`, "");
  return lines.join("\n");
}

export function render(data, format) {
  if (format === "md") return toMarkdown(data);
  if (format === "txt") return toText(data);
  return JSON.stringify(data, null, 2);
}

export const fileName = (title, ext) => `${(title || "conversation").replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "") || "conversation"}.${ext}`;

export function download(name, text, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
