// Turns the backend's export (JSON) into a downloadable file in one of three formats.
export const EXPORT_FORMATS = [
  { id: "md", label: "Markdown", icon: "fileText", ext: "md", mime: "text/markdown" },
  { id: "json", label: "JSON", icon: "braces", ext: "json", mime: "application/json" },
  { id: "txt", label: "Plain text", icon: "alignLeft", ext: "txt", mime: "text/plain" },
];

// What the memory learned, on its own (not the transcript). id = the menu item.
export const MEMORY_EXPORTS = [
  { id: "mem-json", label: "Memory (JSON)", icon: "braces", ext: "memory.json", mime: "application/json" },
  { id: "mem-entities", label: "Entities (CSV)", icon: "layers", ext: "entities.csv", mime: "text/csv" },
  { id: "mem-facts", label: "Facts (CSV)", icon: "share", ext: "facts.csv", mime: "text/csv" },
];

// One CSV cell. Spreadsheets run a cell that starts with = + - @ (or a tab / return) as a FORMULA, and what the AI wrote down came
// from conversations: such a cell gets a ' in front so it stays text. Cells with , " or a line break are quoted.
export function csvCell(value) {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// columns: [[header, row => value], ...]. A BOM at the start makes Excel read the file as UTF-8 (names in Hindi, accents).
export function toCsv(rows, columns) {
  const line = (cells) => cells.map(csvCell).join(",");
  return "\uFEFF" + [line(columns.map(([h]) => h)), ...rows.map((r) => line(columns.map(([, get]) => get(r))))].join("\r\n") + "\r\n";
}

export const ENTITY_COLUMNS = [
  ["name", (e) => e.name],
  ["type", (e) => e.type],
  ["description", (e) => e.description],
  ["mentions", (e) => e.mentions],
  ["versions", (e) => e.versions.length],
  ["last_updated", (e) => e.last_updated],
];
export const FACT_COLUMNS = [
  ["subject", (f) => f.subject],
  ["relation", (f) => f.relation],
  ["object", (f) => f.object],
  ["learned_at", (f) => f.learned_at],
];

// data: the server's memory export. Returns the file text, or null when there is nothing to put in it.
export function renderMemory(data, id) {
  if (id === "mem-entities") return data.entities.length ? toCsv(data.entities, ENTITY_COLUMNS) : null;
  if (id === "mem-facts") return data.facts.length ? toCsv(data.facts, FACT_COLUMNS) : null;
  const empty = !data.entities.length && !data.facts.length && !data.summary.running && !data.summary.before_memory_switch;
  return empty ? null : JSON.stringify(data, null, 2);
}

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
