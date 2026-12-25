// Pure helpers for the chat list and the command palette (unit-tested).

export const GROUP_LABELS = {
  pinned: "Pinned",
  today: "Today",
  yesterday: "Yesterday",
  week: "Previous 7 days",
  older: "Older",
};
const ORDER = ["pinned", "today", "yesterday", "week", "older"];

// Postgres sends an offset ("...+00:00"); SQLite sends none and its times are UTC.
export function parseDate(value) {
  if (value instanceof Date) return value;
  if (typeof value !== "string") return new Date(NaN);
  const hasZone = /(?:[zZ]|[+-]\d\d:?\d\d)$/.test(value);
  return new Date(hasZone ? value : `${value}Z`);
}

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// today | yesterday | week (2-7 days ago) | older
export function dayGroup(date, now = new Date()) {
  const diff = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
  if (diff <= 0) return "today"; // a clock a little ahead of the server still counts as today
  if (diff === 1) return "yesterday";
  if (diff <= 7) return "week";
  return "older";
}

const byRecent = (a, b) => parseDate(b.updated_at) - parseDate(a.updated_at);

// -> [{ id, label, items }] in display order, empty groups left out.
// `pinned: false` (the Archived view) skips the Pinned group.
export function groupConversations(items, { now = new Date(), pinned = true } = {}) {
  const buckets = { pinned: [], today: [], yesterday: [], week: [], older: [] };
  for (const c of items) {
    if (pinned && c.is_pinned) buckets.pinned.push(c);
    else buckets[dayGroup(parseDate(c.updated_at), now)].push(c);
  }
  return ORDER.filter((id) => buckets[id].length).map((id) => ({ id, label: GROUP_LABELS[id], items: buckets[id].sort(byRecent) }));
}

// "14:05" today, "Yesterday", "Mon" this week, "12 Nov" (plus the year when it is not this year)
export function timeLabel(value, now = new Date()) {
  const d = parseDate(value);
  if (Number.isNaN(d.getTime())) return "";
  const g = dayGroup(d, now);
  if (g === "today") return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(d);
  if (g === "yesterday") return "Yesterday";
  if (g === "week") return new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(d);
  const opts = d.getFullYear() === now.getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" };
  return new Intl.DateTimeFormat(undefined, opts).format(d);
}

// Which list a chat belongs to, for the palette: Archived | Pinned | Today | ...
export function groupLabelOf(conv, now = new Date()) {
  if (conv.is_archived) return "Archived";
  if (conv.is_pinned) return GROUP_LABELS.pinned;
  return GROUP_LABELS[dayGroup(parseDate(conv.updated_at), now)];
}

// Ranges [start, end) where every word of `query` occurs in `text` (case-insensitive); null if a word is missing.
export function matchRanges(text, query) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hay = text.toLowerCase();
  const ranges = [];
  for (const w of words) {
    const at = hay.indexOf(w);
    if (at === -1) return null;
    for (let i = at; i !== -1; i = hay.indexOf(w, i + w.length)) ranges.push([i, i + w.length]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}

// Like matchRanges, but never null: highlights whichever words of `query` occur in `text` (used for message snippets,
// which are a short piece of a longer message and may hold only some of the words).
export function softRanges(text, query) {
  const words = (query || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hay = text.toLowerCase();
  const ranges = [];
  for (const w of words) for (let i = hay.indexOf(w); i !== -1; i = hay.indexOf(w, i + w.length)) ranges.push([i, i + w.length]);
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}

// [{ text, match }] pieces for rendering highlights
export function splitByRanges(text, ranges) {
  if (!ranges?.length) return [{ text, match: false }];
  const out = [];
  let at = 0;
  for (const [s, e] of ranges) {
    if (s > at) out.push({ text: text.slice(at, s), match: false });
    out.push({ text: text.slice(s, e), match: true });
    at = e;
  }
  if (at < text.length) out.push({ text: text.slice(at), match: false });
  return out;
}
