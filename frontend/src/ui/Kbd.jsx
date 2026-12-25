import { Icon } from "./Icon.jsx";

// Mac modifier glyphs are not in every font (the command sign shows as an empty box). They are drawn as icons instead.
const GLYPHS = { "⌘": ["keyCmd", "Command"], "⇧": ["keyShift", "Shift"], "⌥": ["keyOpt", "Option"] };
const parts = (text) => String(text).split(/([⌘⇧⌥])/).filter(Boolean);

export function Kbd({ className = "", children, ...rest }) {
  const text = typeof children === "string" ? children : null;
  const hasGlyph = text !== null && /[⌘⇧⌥]/.test(text);
  const label = hasGlyph ? parts(text).map((p) => GLYPHS[p]?.[1] ?? p).join(" ") : undefined;
  return (
    <kbd className={["kbd", className].filter(Boolean).join(" ")} aria-label={label} {...rest}>
      {hasGlyph
        ? parts(text).map((p, i) => (GLYPHS[p] ? <Icon key={i} name={GLYPHS[p][0]} size={11} strokeWidth={2} className="kbd__glyph" /> : <span key={i}>{p}</span>))
        : children}
    </kbd>
  );
}
