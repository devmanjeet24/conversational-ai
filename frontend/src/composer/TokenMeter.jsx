import { useEffect, useRef, useState } from "react";
import { Tooltip } from "../ui";
import { Roll } from "./Roll.jsx";
import { fmt, limitNote, meterState } from "./helpers.js";

const R = 8; // ring radius in a 20px box, stroke 2.5
const C = 2 * Math.PI * R;

// Ring + "228 / 4,000". role=progressbar; announces only when it crosses 70% or 90%.
// `chatKey` resets the "crossed a threshold" memory when another chat opens (no pulse on load).
export function TokenMeter({ used, budget, draft, memoryType, chatKey, typing = false, compactMobile = true }) {
  const m = meterState({ used, budget, draft });
  const prev = useRef({ key: chatKey, level: m.level, over: m.over });
  const [pulse, setPulse] = useState(0);
  const [shake, setShake] = useState(0);
  const [say, setSay] = useState("");

  useEffect(() => {
    const p = prev.current;
    if (p.key === chatKey) {
      if (m.level > p.level) {
        setPulse((n) => n + 1);
        if (!m.over) setSay(m.level === 2 ? "Token usage is above 90 percent." : "Token usage is at 70 percent.");
      }
      if (m.over && !p.over) setShake((n) => n + 1);
    } else {
      setSay("");
      setPulse(0); // another chat opened: no pulse for a level it already had
    }
    prev.current = { key: chatKey, level: m.level, over: m.over };
  }, [chatKey, m.level, m.over]);
  useEffect(() => {
    if (!say) return;
    const id = setTimeout(() => setSay(""), 4000);
    return () => clearTimeout(id);
  }, [say]);

  const tip = `Tokens used in this chat: ${fmt(m.used)} of ${fmt(m.budget)}. ${limitNote(memoryType)}`;
  const low = m.pct < 0.3 && !m.over;

  return (
    <div className="meter" data-level={m.level} data-over={m.over || undefined} data-low={compactMobile && low ? "true" : undefined} data-active={typing || m.level > 0 || m.over ? "true" : "false"}>
      <Tooltip content={tip} side="top" align="start">
        <div
          className="meter__tip"
          role="progressbar"
          tabIndex={typing || m.level > 0 || m.over ? 0 : -1}
          aria-label="Tokens used in this chat"
          aria-valuemin={0}
          aria-valuenow={m.used}
          aria-valuemax={m.budget}
          aria-valuetext={m.over ? `Over the limit by ${fmt(m.overBy)} tokens` : `${fmt(m.used)} of ${fmt(m.budget)} tokens`}
        >
          <svg key={pulse} className="meter__ring" data-pulse={pulse > 0 || undefined} width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <circle className="meter__track" cx="10" cy="10" r={R} fill="none" strokeWidth="2.5" />
            <circle
              className="meter__bar"
              cx="10"
              cy="10"
              r={R}
              fill="none"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={`${(C * m.pct).toFixed(2)} ${C.toFixed(2)}`}
              transform="rotate(-90 10 10)"
            />
          </svg>
          <span className="meter__text">
            {m.over ? (
              <span key={shake} className="meter__over" data-shake={shake > 0 || undefined}>
                Over limit by {fmt(m.overBy)}
              </span>
            ) : (
              <>
                <Roll value={fmt(m.used)} /> / {fmt(m.budget)}
              </>
            )}
          </span>
        </div>
      </Tooltip>
      <span className="sr-only" role="status">
        {say}
      </span>
    </div>
  );
}
