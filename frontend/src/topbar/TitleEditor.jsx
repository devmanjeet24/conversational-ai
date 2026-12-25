import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon.jsx";
import { Tooltip } from "../ui/Tooltip.jsx";
import { prefersReducedMotion } from "../motion.js";

// The chat title: click to edit in place. Enter saves, Esc reverts, blur saves. A check fades in and out after a save.
// When the AI names a new chat ("New Conversation" -> real title) the new title types itself in, 30ms a character.
// The input sizes to its text (a hidden mirror in the same grid cell) and truncates with an ellipsis; the tooltip
// shows the full title only when it is cut off.
const PLACEHOLDER_TITLE = "New Conversation";
const TYPE_MS = 30;

export default function TitleEditor({ id, title, onSave, disabled = false }) {
  const [value, setValue] = useState(title);
  const [focused, setFocused] = useState(false);
  const [typing, setTyping] = useState(false);
  const [savedTick, setSavedTick] = useState(0);
  const [cut, setCut] = useState(false);
  const inputRef = useRef(null);
  const skipBlur = useRef(false);
  const focusing = useRef(false);
  const prev = useRef({ id, title });

  // Follow the prop: another chat, a rename elsewhere (sidebar), or the AI's auto-title
  useEffect(() => {
    const p = prev.current;
    prev.current = { id, title };
    if (id !== p.id) {
      setTyping(false);
      setValue(title);
      return undefined;
    }
    if (title === p.title || focused) return undefined;
    if (p.title !== PLACEHOLDER_TITLE || prefersReducedMotion()) {
      setValue(title);
      return undefined;
    }
    let i = 0;
    setTyping(true);
    setValue("");
    const timer = setInterval(() => {
      i += 1;
      setValue(title.slice(0, i));
      if (i >= title.length) {
        clearInterval(timer);
        setTyping(false);
      }
    }, TYPE_MS);
    return () => {
      clearInterval(timer);
      setTyping(false);
      setValue(title);
    };
  }, [id, title]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = () => {
    if (skipBlur.current) {
      skipBlur.current = false;
      return;
    }
    const next = value.trim();
    if (!next || next === title) {
      setValue(title);
      return;
    }
    onSave(next);
    setValue(next);
    setSavedTick((n) => n + 1);
  };

  const onKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (e.key === "Escape") {
      e.stopPropagation();
      skipBlur.current = true;
      setValue(title);
      e.currentTarget.blur();
    }
  };

  const measure = () => {
    const el = inputRef.current;
    if (el) setCut(el.scrollWidth > el.clientWidth + 1);
  };

  return (
    <span className="tb-title" data-typing={typing || undefined}>
      <Tooltip content={!focused && !typing && cut ? title : null} side="bottom" align="start" className="tb-title__tip" onHoverStart={measure}>
        <span className="tb-title__box">
          <span className="tb-title__mirror" aria-hidden="true">{value || " "}</span>
          <input
            ref={inputRef}
            className="tb-title__input"
            aria-label="Chat title"
            value={value}
            readOnly={typing || disabled}
            maxLength={200}
            spellCheck={false}
            onChange={(e) => setValue(e.target.value)}
            onFocus={(e) => {
              setFocused(true);
              const el = e.target;
              el.select();
            }}
            // Safari clears the selection on the mouseup that ends the focusing click; keep it selected
            onMouseDown={(e) => { focusing.current = document.activeElement !== e.currentTarget; }}
            onMouseUp={(e) => { if (focusing.current) e.preventDefault(); focusing.current = false; }}
            onBlur={() => {
              setFocused(false);
              commit();
            }}
            onKeyDown={onKeyDown}
          />
        </span>
      </Tooltip>
      {savedTick > 0 && (
        <span key={savedTick} className="tb-title__saved" role="status" aria-label="Title saved">
          <Icon name="check" />
        </span>
      )}
    </span>
  );
}
