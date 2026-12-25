// On/off switch (role="switch"). The thumb moves with a spring on transform only. Space / Enter toggle (native button).
export function Switch({ checked, onChange, label, id, disabled, className = "" }) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={["ui-switch", className].filter(Boolean).join(" ")}
      onClick={() => onChange(!checked)}
    >
      <span className="ui-switch__thumb" aria-hidden="true" />
    </button>
  );
}
