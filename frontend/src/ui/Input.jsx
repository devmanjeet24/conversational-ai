import { forwardRef, useId } from "react";

function Field({ id, label, hint, error, children }) {
  if (!label && !hint && !error) return children;
  return (
    <div className="ui-field">
      {label && <label className="ui-field__label" htmlFor={id}>{label}</label>}
      {children}
      {hint && !error && <span className="ui-field__hint" id={`${id}-hint`}>{hint}</span>}
      {error && <span className="ui-field__error" id={`${id}-err`} role="alert">{error}</span>}
    </div>
  );
}

const describedBy = (id, hint, error) => (error ? `${id}-err` : hint ? `${id}-hint` : undefined);

// size: sm(32) | md(36) | lg(40)
export const Input = forwardRef(function Input({ label, hint, error, size = "md", className = "", id, ...rest }, ref) {
  const auto = useId();
  const fid = id || auto;
  const cls = ["ui-input", size !== "md" && `ui-input--${size}`, className].filter(Boolean).join(" ");
  return (
    <Field id={fid} label={label} hint={hint} error={error}>
      <input ref={ref} id={fid} className={cls} aria-invalid={error ? true : undefined} aria-describedby={describedBy(fid, hint, error)} {...rest} />
    </Field>
  );
});

export const Textarea = forwardRef(function Textarea({ label, hint, error, className = "", id, ...rest }, ref) {
  const auto = useId();
  const fid = id || auto;
  const cls = ["ui-textarea", className].filter(Boolean).join(" ");
  return (
    <Field id={fid} label={label} hint={hint} error={error}>
      <textarea ref={ref} id={fid} className={cls} aria-invalid={error ? true : undefined} aria-describedby={describedBy(fid, hint, error)} {...rest} />
    </Field>
  );
});
