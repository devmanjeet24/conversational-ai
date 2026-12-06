// Checkbox with a drawn check: the tick is revealed left to right with clip-path (not stroke-dashoffset).
export function Checkbox({ checked, onChange, label, id, disabled, className = "" }) {
  return (
    <label className={["ui-check", disabled && "is-disabled", className].filter(Boolean).join(" ")}>
      <input id={id} type="checkbox" className="ui-check__input" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="ui-check__box" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path className="ui-check__tick" d="M3.5 8.5l3 3 6-7" />
        </svg>
      </span>
      {label && <span className="ui-check__label">{label}</span>}
    </label>
  );
}
