// Pure helpers for the Memory panel: names, types, graph building, relative time, sentence diff.
import { parseDate } from "../sidebar/grouping.js";

export const norm = (s) => String(s || "").trim().toLowerCase();

// The five colour slots (--ent-1..5) are person, place, organisation, concept, event.
// The backend lets the model pick any type word, so every raw type maps onto one of the five.
export const BUCKETS = ["person", "place", "organisation", "concept", "event"];
export function bucketOf(type) {
  const t = norm(type);
  if (/^(person|people|human|user|character)/.test(t)) return "person";
  if (/^(place|location|city|country|region|address|venue|site)/.test(t)) return "place";
  if (/^(org|company|team|institution|business|group|agency|school|university)/.test(t)) return "organisation";
  if (/^(date|event|meeting|trip|deadline|time|holiday|festival|occasion)/.test(t)) return "event";
  return "concept"; // project, technology, tool, concept, other ...
}
export const bucketIndex = (type) => BUCKETS.indexOf(bucketOf(type)) + 1;

export function timeAgo(value, now = Date.now()) {
  const d = value instanceof Date ? value : parseDate(value);
  if (!d || Number.isNaN(+d)) return "";
  const s = Math.max(0, Math.round((now - +d) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

// "2 min ago" wording for the summary meta row
export function timeAgoLong(value, now = Date.now()) {
  const d = parseDate(value);
  if (!d || Number.isNaN(+d)) return "";
  const s = Math.max(0, Math.round((now - +d) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

// Entities grouped by raw type, groups A-Z, newest first inside a group
export function groupEntities(list) {
  const map = new Map();
  for (const e of list) {
    const k = norm(e.entity_type) || "other";
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(e);
  }
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([type, items]) => ({ type, items: items.sort((a, b) => (+parseDate(b.last_updated) || 0) - (+parseDate(a.last_updated) || 0)) }));
}

// Triples -> graph. The backend only says "subject" / "object", so a node takes its type from the entity with the same name (if any).
export function buildGraph(graph, entities) {
  const byKey = new Map(entities.map((e) => [norm(e.name), e]));
  const degree = new Map();
  for (const l of graph.links) {
    degree.set(l.source, (degree.get(l.source) || 0) + 1);
    degree.set(l.target, (degree.get(l.target) || 0) + 1);
  }
  const nodes = graph.nodes.map((n) => {
    const ent = byKey.get(norm(n.label || n.id));
    const type = ent ? norm(ent.entity_type) || "other" : "other";
    return { id: n.id, label: n.label || n.id, key: norm(n.label || n.id), type, bucket: bucketOf(type), description: ent?.description || "", entityId: ent?.id ?? null, degree: degree.get(n.id) || 0 };
  });
  return { nodes, links: graph.links.map((l) => ({ source: l.source, target: l.target, label: l.label })) };
}

export const nodeRadius = (degree) => Math.min(12, 5 + degree * 1.5);

// Sentences of a summary, and which of them are new compared with the previous text
export const splitSentences = (text) => (String(text || "").match(/[^.!?\n]+(?:[.!?]+["')\]]*|\n|$)\s*/g) || []).filter((s) => s.trim());
export function changedSentences(prev, next) {
  const before = new Set(splitSentences(prev).map((s) => s.trim()));
  return new Set(splitSentences(next).map((s, i) => [s, i]).filter(([s]) => !before.has(s.trim())).map(([, i]) => i));
}
