import { useRef } from "react";

// Generic segmented control (radiogroup) with a sliding pill (transform only).
// ArrowLeft/Right/Up/Down move the selection, Home / End jump to the ends.
// options: [{ value, label }]    size: md (32) | sm (28)
export function Segmented({ label, options, value, onChange, size = "md", className = "" }) {
  const refs = useRef([]);
  const index = Math.max(0, options.findIndex((o) => o.value === value));

  const choose = (i) => {
    const n = (i + options.length) % options.length;
    onChange(options[n].value);
    refs.current[n]?.focus();
  };
  const onKeyDown = (e) => {
    const keys = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: options.length - 1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    choose(keys[e.key]);
  };

  return (
    <div
      className={["ui-seg", size === "sm" && "ui-seg--sm", className].filter(Boolean).join(" ")}
      role="radiogroup"
      aria-label={label}
      style={{ "--seg-index": index, "--seg-n": options.length }}
      onKeyDown={onKeyDown}
    >
      <span className="ui-seg__pill" aria-hidden="true" />
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => (refs.current[i] = el)}
          type="button"
          role="radio"
          aria-checked={i === index}
          tabIndex={i === index ? 0 : -1}
          className="ui-seg__opt"
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
