import { useRef } from "react";
import { Icon, IconButton, IconSwap, Tooltip } from "../ui";
import { PREFERENCES } from "./resolve.js";
import { useTheme } from "./ThemeProvider.jsx";

const LABEL = { light: "Light", dark: "Dark", system: "System" };
const ICON = { light: "sun", dark: "moon", system: "monitor" };

// Quick toggle: cycles Light -> Dark -> System. The icon rotates and fades (160ms).
export function ThemeToggle({ side = "top", align = "center", className = "" }) {
  const { preference, cycle } = useTheme();
  const label = `Theme: ${LABEL[preference]}`;
  return (
    <Tooltip content={label} side={side} align={align}>
      <IconButton label={label} className={className} onClick={(e) => cycle(e.currentTarget)}>
        <IconSwap names={["sun", "moon", "monitor"]} active={ICON[preference]} variant="rotate" size="bar" />
      </IconButton>
    </Tooltip>
  );
}

// A tiny preview of a theme, drawn with that theme's own tokens (nested data-theme re-scopes them).
function Swatch({ value }) {
  return (
    <span className="ui-seg__swatch" aria-hidden="true">
      {value === "system" ? (
        <>
          <span data-theme="light" className="ui-seg__tone ui-seg__tone--left" />
          <span data-theme="dark" className="ui-seg__tone ui-seg__tone--right" />
        </>
      ) : (
        <span data-theme={value} className="ui-seg__tone" />
      )}
    </span>
  );
}

// 3-option segmented control (radiogroup) with a sliding pill. ArrowLeft / ArrowRight move the
// selection (it applies at once, like native radios); Home / End jump to the ends.
export function ThemeSegmented({ label = "Theme" }) {
  const { preference, setPreference } = useTheme();
  const refs = useRef([]);
  const index = Math.max(0, PREFERENCES.indexOf(preference));

  const choose = (i) => {
    const n = (i + PREFERENCES.length) % PREFERENCES.length;
    const el = refs.current[n];
    setPreference(PREFERENCES[n], el);
    el?.focus();
  };
  const onKeyDown = (e) => {
    const keys = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: PREFERENCES.length - 1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    choose(keys[e.key]);
  };

  return (
    <div className="ui-seg" role="radiogroup" aria-label={label} style={{ "--seg-index": index }} onKeyDown={onKeyDown}>
      <span className="ui-seg__pill" aria-hidden="true" />
      {PREFERENCES.map((value, i) => (
        <button
          key={value}
          ref={(el) => (refs.current[i] = el)}
          type="button"
          role="radio"
          aria-checked={i === index}
          tabIndex={i === index ? 0 : -1}
          className="ui-seg__opt"
          onClick={(e) => setPreference(value, e.currentTarget)}
        >
          <Swatch value={value} />
          {LABEL[value]}
        </button>
      ))}
    </div>
  );
}
