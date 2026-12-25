// Rehype plugin for the block that is still streaming:
//  1. text that arrived in the last few frames is wrapped in <span class="tk">, so only the NEW text fades in
//     (old text is not touched, nothing moves). `marks` are source offsets where a new chunk begins.
//  2. a trailing <span class="stream-dot"> after the last character.
// Text nodes carry their source offset in `position`, which is how a chunk is matched to its text.
const BLOCK = new Set(["pre", "table", "hr", "img", "ul", "ol", "blockquote"]);

function wrapText(node, marks) {
  if (!node.children) return;
  const next = [];
  for (const child of node.children) {
    if (child.type === "element" && child.tagName !== "pre") wrapText(child, marks); // code blocks stream on their own
    const start = child.type === "text" ? child.position?.start?.offset : undefined;
    if (child.type !== "text" || start === undefined) {
      next.push(child);
      continue;
    }
    const end = start + child.value.length;
    const cuts = marks.filter((m) => m > start && m < end).map((m) => m - start);
    const first = marks[0];
    if (first >= end) {
      next.push(child);
      continue;
    }
    // [plain part before the oldest recent chunk][one span per recent chunk]
    const points = [0, ...cuts, child.value.length];
    for (let i = 0; i < points.length - 1; i++) {
      const value = child.value.slice(points[i], points[i + 1]);
      if (!value) continue;
      const at = start + points[i];
      if (at >= first) next.push({ type: "element", tagName: "span", properties: { className: ["tk"] }, children: [{ type: "text", value }] });
      else next.push({ type: "text", value });
    }
  }
  node.children = next;
}

function lastInline(node) {
  const kids = (node.children || []).filter((c) => c.type !== "text" || c.value.trim() !== "");
  const last = kids[kids.length - 1];
  if (!last || last.type !== "element" || BLOCK.has(last.tagName)) return node;
  if (last.tagName === "span" && last.properties?.className?.includes("tk")) return node;
  return lastInline(last);
}

export default function rehypeStream({ marks = [], dot = null } = {}) {
  return (tree) => {
    if (marks.length) wrapText(tree, [...marks].sort((a, b) => a - b));
    if (dot) {
      const host = lastInline(tree);
      const target = host === tree ? { type: "element", tagName: "p", properties: { className: ["tail"] }, children: [] } : host;
      target.children.push({ type: "element", tagName: "span", properties: { className: ["stream-dot"], "data-state": dot, ariaHidden: "true" }, children: [] });
      if (host === tree) tree.children.push(target);
    }
  };
}
