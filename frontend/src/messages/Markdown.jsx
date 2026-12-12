import { memo, useMemo, useRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import CodeBlock from "./CodeBlock.jsx";
import { MessageContext } from "./context.js";
import rehypeStream from "./rehypeStream.js";
import rehypeEntities from "./rehypeEntities.js";
import { memoryStore, useMemoryStore } from "../memory/store.js";
import { repairMarkdown, splitBlocks } from "./repair.js";
import { useEdgeFadeX } from "../scroll.js";

// Markdown for chat replies. react-markdown (no raw HTML) + GFM tables / task lists + rehype-sanitize on top.
// While a reply streams the text is closed off first (repair.js), finished blocks are rendered once and kept
// (memo), and only the last block re-renders, with the new text fading in and a dot after the last character.

const textOf = (n) => (n.type === "text" ? n.value : (n.children || []).map(textOf).join(""));

// A table that is wider than the column scrolls sideways; the edge that has more content fades so that is visible.
function ScrollTable({ children }) {
  const ref = useRef(null);
  useEdgeFadeX(ref);
  return (
    <div className="md-table" ref={ref} tabIndex={0} role="region" aria-label="Table">
      <table>{children}</table>
    </div>
  );
}

const components = {
  a: ({ node, ...p }) => <a {...p} target="_blank" rel="noopener noreferrer" />,
  img: ({ node, alt, ...p }) => <img alt={alt || ""} loading="lazy" decoding="async" {...p} />,
  table: ({ node, children }) => <ScrollTable>{children}</ScrollTable>,
  pre: ({ node }) => {
    const code = node.children?.find((c) => c.tagName === "code");
    const cls = code?.properties?.className;
    const lang = (Array.isArray(cls) ? cls : [cls]).map(String).find((c) => c.startsWith("language-"))?.slice(9) || "";
    return <CodeBlock lang={lang} code={code ? textOf(code) : textOf(node)} />;
  },
};

const sameMarks = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

const Block = memo(
  function Block({ text, marks, dot, names }) {
    return (
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize, [rehypeStream, { marks, dot }], [rehypeEntities, { names }]]}
        components={components}
      >
        {text}
      </ReactMarkdown>
    );
  },
  (a, b) => a.text === b.text && a.dot === b.dot && a.names === b.names && sameMarks(a.marks, b.marks)
);

const NONE = [];

function Markdown({ text, streaming = false, fresh = false, marks = NONE, dot = null }) {
  const blocks = useMemo(() => splitBlocks(streaming ? repairMarkdown(text) : text), [text, streaming]);
  const ctx = useMemo(() => ({ streaming, fresh }), [streaming, fresh]);
  const names = useMemoryStore((s) => s.names);
  const over = (e) => {
    const el = e.target.closest?.(".ent-ref");
    if (el) memoryStore.hover(el.dataset.ent);
  };
  const out = (e) => e.target.closest?.(".ent-ref") && memoryStore.hover(null);
  // Offsets of each block inside the original text (blocks were split on "\n", so +1 per join)
  const starts = useMemo(() => {
    let at = 0;
    return blocks.map((b) => {
      const s = at;
      at += b.length + 1;
      return s;
    });
  }, [blocks]);

  return (
    <MessageContext.Provider value={ctx}>
      <div className="md" onPointerOver={over} onPointerOut={out}>
        {blocks.map((b, i) => {
          const last = i === blocks.length - 1;
          const own = last && marks.length ? marks.map((m) => m - starts[i]).filter((m) => m >= 0) : NONE;
          return <Block key={i} text={b} marks={own.length ? own : NONE} dot={last ? dot : null} names={names} />;
        })}
      </div>
    </MessageContext.Provider>
  );
}

export default memo(Markdown);
