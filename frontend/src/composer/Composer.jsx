import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon, Kbd } from "../ui";
import { prefersReducedMotion } from "../motion.js";
import { usePrefs } from "../prefs.js";
import { TokenMeter } from "./TokenMeter.jsx";
import { estimateTokens, meterState, DEFAULT_BUDGET } from "./helpers.js";

const FIELD_SIZING = typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content");
const MAX_LINES = 8;
const springEasing = () => getComputedStyle(document.documentElement).getPropertyValue("--ease-spring").trim() || "cubic-bezier(.22,1,.36,1)";

// The message box. mode "welcome" = centred under the greeting (no chat yet), "chat" = floating at the bottom of the main column.
// When the mode changes the box travels between the two places (FLIP: transform only).
export default function Composer({
  mode,
  value,
  onChange,
  onSend,
  onStop,
  streaming,
  busy, // a chat is being created for the first message
  enabled = true,
  personaName,
  audit,
  memoryType,
  chatKey,
  hintsDone,
}) {
  const root = useRef(null);
  const box = useRef(null);
  const area = useRef(null);
  const lastRect = useRef(null);
  const lastMode = useRef(mode);

  const prefs = usePrefs();
  const budget = Math.min(prefs.tokenLimit, audit?.total_budget ?? DEFAULT_BUDGET); // Settings > Memory defaults > Token limit (display; the server uses its own 4,000)
  const draft = estimateTokens(value);
  const meter = meterState({ used: audit?.total_used_tokens ?? 0, budget, draft });
  const canSend = enabled && !busy && !streaming && value.trim().length > 0 && !meter.over;

  // ---- FLIP between welcome and chat
  useLayoutEffect(() => {
    const el = root.current;
    const r = el.getBoundingClientRect();
    if (lastMode.current !== mode && lastRect.current && !prefersReducedMotion()) {
      const dx = lastRect.current.left - r.left;
      const dy = lastRect.current.top - r.top;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 560, easing: springEasing() });
    }
    lastMode.current = mode;
    lastRect.current = r;
  });

  // ---- tell the message list how much room the box takes (it scrolls under the box)
  useLayoutEffect(() => {
    const el = root.current;
    const host = el.parentElement;
    const set = () => host.style.setProperty("--composer-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---- auto-grow: CSS `field-sizing: content` where supported, otherwise measure scrollHeight in a frame
  useEffect(() => {
    if (FIELD_SIZING) return;
    const el = area.current;
    const id = requestAnimationFrame(() => {
      el.style.height = "auto";
      const line = parseFloat(getComputedStyle(el).lineHeight) || 24;
      el.style.height = `${Math.min(el.scrollHeight, line * MAX_LINES)}px`;
    });
    return () => cancelAnimationFrame(id);
  }, [value, mode]);

  // ---- placeholder crossfades when the persona changes
  const label = personaName ? `Message ${personaName}…` : "Message…";
  const [ph, setPh] = useState({ cur: label, prev: null });
  useEffect(() => {
    setPh((s) => (s.cur === label ? s : { cur: label, prev: s.cur }));
  }, [label]);
  useEffect(() => {
    if (ph.prev === null) return;
    const id = setTimeout(() => setPh((s) => ({ ...s, prev: null })), 180);
    return () => clearTimeout(id);
  }, [ph.cur, ph.prev]);

  const submit = (e) => {
    e?.preventDefault();
    if (!canSend) return;
    if (!prefersReducedMotion()) box.current?.animate([{ transform: "scaleY(.985)" }, { transform: "none" }], { duration: 160, easing: "cubic-bezier(.22,1,.36,1)" });
    onSend();
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") return e.currentTarget.blur();
    if (e.key !== "Enter" || e.shiftKey) return;
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; // IME: Enter confirms a candidate, it does not send
    e.preventDefault();
    submit();
  };

  return (
    <div className="cmp" ref={root} data-mode={mode}>
      <form className="cmp__box" ref={box} onSubmit={submit} data-over={meter.over || undefined} aria-busy={streaming || undefined}>
        <div className="cmp__field">
          <textarea
            id="message-input"
            ref={area}
            className="ui-cmp-input"
            value={value}
            rows={1}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            aria-label={personaName ? `Message ${personaName}` : "Message"}
            disabled={!enabled}
            enterKeyHint="send"
            autoComplete="off"
          />
          {value === "" && (
            <span className="cmp__ph" aria-hidden="true">
              {ph.prev !== null && (
                <span key={`o${ph.prev}`} className="cmp__ph-old">
                  {ph.prev}
                </span>
              )}
              <span key={`c${ph.cur}`} className={ph.prev !== null ? "cmp__ph-new" : undefined}>
                {ph.cur}
              </span>
            </span>
          )}
        </div>

        <div className="cmp__foot">
          <TokenMeter used={audit?.total_used_tokens ?? 0} budget={budget} draft={draft} memoryType={memoryType} chatKey={chatKey} />
          <div className="cmp__hints" data-done={hintsDone || undefined}>
            <span className="cmp__hint">
              <Kbd>Enter</Kbd> to send
            </span>
            <span className="cmp__hint cmp__hint--nl">
              <Kbd>Shift+Enter</Kbd> for new line
            </span>
          </div>
          <button
            type={streaming ? "button" : "submit"}
            className="ui-cmp-send"
            data-stop={streaming || undefined}
            disabled={!streaming && !canSend}
            aria-label={streaming ? "Stop generating" : "Send message"}
            aria-busy={streaming || undefined}
            onClick={streaming ? onStop : undefined}
          >
            <Icon name="send" size={16} strokeWidth={2} className="ui-cmp-send__ic ui-cmp-send__ic--send" />
            <Icon name="stop" size={14} className="ui-cmp-send__ic ui-cmp-send__ic--stop" />
          </button>
        </div>
      </form>
    </div>
  );
}
