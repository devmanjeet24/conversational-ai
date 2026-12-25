import { memo, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon, IconSwap } from "../ui";
import { copyText } from "./clipboard.js";
import { MessageContext } from "./context.js";

// A fenced code block: Shiki highlighting (one light + one dark theme, picked by CSS from data-theme; loaded lazily),
// a 36px header with the language, a Wrap toggle and Copy. Blocks over 24 lines collapse to 16 with a "Show more" bar
// that animates grid-template-rows between two pixel values. No line numbers.
const COLLAPSE_OVER = 24;
const COLLAPSED_LINES = 16;
const LINE_PX = 20; // keep in sync with --code-lh in messages.css
const PAD_PX = 24; // vertical padding of the scroller

function CodeBlock({ lang, code }) {
  const { streaming, fresh } = useContext(MessageContext);
  const text = code.replace(/\n$/, "");
  const lines = text.split("\n");
  const [html, setHtml] = useState(null);
  const [wrap, setWrap] = useState(false);
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(() => streaming || fresh);
  const [full, setFull] = useState(0);
  const innerRef = useRef(null);
  const label = (lang || "text").toLowerCase();
  const collapsible = lines.length > COLLAPSE_OVER;

  // Highlight (debounced while tokens are still coming; plain text shows in the meantime with the same metrics)
  useEffect(() => {
    let live = true;
    const id = setTimeout(
      async () => {
        try {
          const { highlightLines } = await import("./highlight.js");
          const out = await highlightLines(text, lang);
          if (live) setHtml(out);
        } catch {
          if (live) setHtml(null);
        }
      },
      streaming ? 160 : 0
    );
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [text, lang, streaming]);

  // The expanded height in px (so the collapse can animate between two lengths)
  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el || !collapsible) return undefined;
    const measure = () => setFull(el.scrollHeight + PAD_PX);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [collapsible, wrap]);

  useEffect(() => {
    if (!copied) return undefined;
    const id = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(id);
  }, [copied]);

  const onCopy = async () => {
    if (streaming) return;
    if (await copyText(text)) setCopied(true);
  };

  const collapsed = collapsible && !expanded;
  const rows = collapsible ? `${collapsed ? COLLAPSED_LINES * LINE_PX + PAD_PX : full || COLLAPSED_LINES * LINE_PX + PAD_PX}px` : "auto";
  const hidden = lines.length - COLLAPSED_LINES;

  return (
    <figure className="code" data-wrap={wrap || undefined} data-streaming={streaming || undefined}>
      <figcaption className="code__head">
        <span className="code__lang">{label}</span>
        <span className="code__tools">
          <button type="button" className="code__btn" aria-pressed={wrap} onClick={() => setWrap((w) => !w)}>
            <Icon name="wrap" />
            <span>Wrap</span>
          </button>
          <button type="button" className="code__btn" onClick={onCopy} disabled={streaming} aria-label={copied ? "Copied" : "Copy code"}>
            <IconSwap names={["copy", "check"]} active={copied ? "check" : "copy"} />
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </span>
      </figcaption>
      <div className="code__body" data-collapsed={collapsed || undefined} style={{ gridTemplateRows: rows }}>
        <div className="code__clip">
          <div className="code__scroll" tabIndex={0} role="region" aria-label={`${label} code`}>
            <pre ref={innerRef} className="code__pre">
              <code className="code__code">
                {html ? (
                  <span dangerouslySetInnerHTML={{ __html: html }} />
                ) : (
                  lines.map((l, i) => (
                    <span key={i}>
                      <span className="line">{l}</span>
                      {i < lines.length - 1 ? "\n" : ""}
                    </span>
                  ))
                )}
              </code>
            </pre>
          </div>
        </div>
      </div>
      {collapsible && (
        <button type="button" className="code__more" aria-expanded={!collapsed} onClick={() => setExpanded((e) => !e)}>
          <Icon name="chevronDown" />
          <span>{collapsed ? `Show more · ${hidden} more lines` : "Show less"}</span>
        </button>
      )}
    </figure>
  );
}

export default memo(CodeBlock);
