// Streaming-safe markdown: tokens arrive in the middle of a construct, so before every render the text is
// closed off just enough for the parser to show what is coming (an open code fence, **bold, `code`, a half link).
// Pure function; the text that is stored and copied is never changed, only what is parsed.

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

// Walks the text line by line: returns { inFence, fence } at the end, and the text outside code (for inline checks)
function scan(text) {
  let fence = null;
  const outside = [];
  for (const line of text.split("\n")) {
    const m = FENCE.exec(line);
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1]) fence = null;
    } else if (m) {
      fence = m[1];
    } else {
      outside.push(line);
    }
  }
  return { fence, outside: outside.join("\n") };
}

const count = (s, re) => (s.match(re) || []).length;

export function repairMarkdown(text) {
  if (!text) return text;
  const { fence, outside } = scan(text);
  if (fence) return `${text}${text.endsWith("\n") ? "" : "\n"}${fence}`; // an open fence: show it as a code block already

  let out = text;
  // Half a link at the very end: "[label](https://exa"  ->  "[label]"; "[label" stays text
  out = out.replace(/\[([^\]\n]*)\]\([^)\s]*$/, "[$1]");
  // Open inline markers on the last line only (earlier lines were closed or are real text)
  const lastLineStart = out.lastIndexOf("\n") + 1;
  const last = out.slice(lastLineStart);
  if (FENCE.test(last)) return out;
  const stripped = last.replace(/\\./g, "");
  let tail = "";
  if (count(stripped, /`/g) % 2 === 1) tail += "`";
  else {
    const noCode = stripped.replace(/`[^`]*`/g, "");
    if (count(noCode, /\*\*/g) % 2 === 1) tail += "**";
    if (count(noCode, /~~/g) % 2 === 1) tail += "~~";
    if (count(noCode, /__/g) % 2 === 1) tail += "__";
  }
  void outside;
  return out + tail;
}

// Splits text into top-level blocks at blank lines outside code fences, so finished blocks can be rendered once
// and kept (memoised) while only the last block changes. A blank line followed by a list marker or an indented line
// does NOT split (it is still the same list).
const LIST = /^\s*([-*+]|\d+[.)])\s/;
export function splitBlocks(text) {
  const lines = text.split("\n");
  const blocks = [];
  let cur = [];
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = FENCE.exec(line);
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1]) fence = null;
    } else if (m) fence = m[1];
    cur.push(line);
    if (!fence && line.trim() === "") {
      // look ahead to the next non-blank line
      let j = i + 1;
      while (j < lines.length && lines[j].trim() === "") j++;
      const next = lines[j];
      if (next !== undefined && !/^\s/.test(next) && !LIST.test(next)) {
        blocks.push(cur.join("\n"));
        cur = [];
      }
    }
  }
  if (cur.length) blocks.push(cur.join("\n"));
  return blocks;
}
