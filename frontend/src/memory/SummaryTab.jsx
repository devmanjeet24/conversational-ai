import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../ui";
import { changedSentences, splitSentences, timeAgoLong } from "./helpers.js";
import { useNow } from "./hooks.js";

// The running summary as plain serif text on the panel. When it changes the old text fades out, the new one fades in,
// and the sentences that are new are tinted for a moment. Earlier versions fold away in a disclosure.
export default function SummaryTab({ summary, loaded, memoryType, history }) {
  const text = summary?.running_summary || "";
  const now = useNow();
  const [shown, setShown] = useState({ cur: text, prev: null, changed: new Set(), n: 0 });
  const first = useRef(true);

  useEffect(() => {
    setShown((s) => {
      if (s.cur === text) return s;
      if (first.current) return { cur: text, prev: null, changed: new Set(), n: s.n };
      return { cur: text, prev: s.cur, changed: s.cur ? changedSentences(s.cur, text) : new Set(), n: s.n + 1 };
    });
    if (loaded) first.current = false;
  }, [text, loaded]);
  useEffect(() => {
    if (shown.prev === null) return;
    const id = setTimeout(() => setShown((s) => ({ ...s, prev: null })), 220);
    return () => clearTimeout(id);
  }, [shown.n, shown.prev]);

  const [open, setOpen] = useState(false);
  const earlier = useMemo(() => {
    const list = [];
    if (summary?.pre_switch_summary) list.push({ id: "pre", label: "Before switching memory", text: summary.pre_switch_summary });
    for (const h of history) list.push({ id: `h${h.at}`, label: `Earlier · ${timeAgoLong(h.at, now)}`, text: h.text });
    return list;
  }, [summary?.pre_switch_summary, history, now]);

  if (loaded && !text && earlier.length === 0)
    return <p className="mem-empty">No summary yet.{memoryType === "summary" || memoryType === "hybrid" ? " It appears after a few messages." : " Switch to Summary or Hybrid memory and it appears after a few messages."}</p>;

  const sentences = splitSentences(shown.cur);
  return (
    <div className="sum">
      {text && (
        <>
          <p className="sum__meta mem-stagger" style={{ "--i": 1 }}>
            Updated {timeAgoLong(summary.updated_at, now) || "just now"} · {summary.tokens ?? 0} tokens
          </p>
          <div className="sum__stack mem-stagger" style={{ "--i": 2 }}>
            {shown.prev !== null && (
              <p className="sum__text sum__text--old" aria-hidden="true">
                {shown.prev}
              </p>
            )}
            <p key={shown.n} className={["sum__text", shown.prev !== null && "sum__text--new"].filter(Boolean).join(" ")}>
              {sentences.map((s, i) => (shown.changed.has(i) ? <mark key={i} className="sum__changed">{s}</mark> : <span key={i}>{s}</span>))}
            </p>
          </div>
        </>
      )}
      {earlier.length > 0 && (
        <div className="sum__earlier mem-stagger" style={{ "--i": 3 }}>
          <button type="button" className="ui-mem-disclosure" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon name="chevronDown" />
            Earlier versions ({earlier.length})
          </button>
          <div className="sum__earlier-body" data-open={open}>
            <div className="sum__earlier-in">
              {earlier.map((v) => (
                <div key={v.id} className="sum__ver">
                  <span className="mem-label">{v.label}</span>
                  <p className="sum__text sum__text--ver">{v.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
