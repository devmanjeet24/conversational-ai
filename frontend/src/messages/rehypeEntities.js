// Rehype plugin: names the Memory panel knows about get a dotted underline in chat replies.
// Runs after the sanitiser, skips code, links and anything already marked. `names` = lower-cased names joined by \u0001, longest first.
const SKIP = new Set(["code", "pre", "a", "button", "script", "style"]);
const cache = new Map();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function regexFor(names) {
  if (!names) return null;
  if (cache.has(names)) return cache.get(names);
  const parts = names.split("\u0001").filter(Boolean).map(esc);
  const re = parts.length ? new RegExp(`(?<![\\p{L}\\p{N}_])(${parts.join("|")})(?![\\p{L}\\p{N}_])`, "giu") : null;
  if (cache.size > 20) cache.clear();
  cache.set(names, re);
  return re;
}

function walk(node, re) {
  if (!node.children) return;
  const next = [];
  for (const child of node.children) {
    if (child.type === "element") {
      if (!SKIP.has(child.tagName) && !child.properties?.className?.includes?.("ent-ref")) walk(child, re);
      next.push(child);
      continue;
    }
    if (child.type !== "text" || !child.value) {
      next.push(child);
      continue;
    }
    re.lastIndex = 0;
    let at = 0;
    let m;
    let hit = false;
    while ((m = re.exec(child.value))) {
      hit = true;
      if (m.index > at) next.push({ type: "text", value: child.value.slice(at, m.index) });
      next.push({ type: "element", tagName: "span", properties: { className: ["ent-ref"], "data-ent": m[0].toLowerCase() }, children: [{ type: "text", value: m[0] }] });
      at = m.index + m[0].length;
    }
    if (!hit) next.push(child);
    else if (at < child.value.length) next.push({ type: "text", value: child.value.slice(at) });
  }
  node.children = next;
}

export default function rehypeEntities({ names = "" } = {}) {
  return (tree) => {
    const re = regexFor(names);
    if (re) walk(tree, re);
  };
}
