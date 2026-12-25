import { forwardRef } from "react";

// variant: primary | secondary | ghost | danger     size: xs(28) | sm(32) | md(36) | lg(40)
export const Button = forwardRef(function Button(
  { variant = "secondary", size = "md", loading = false, block = false, disabled, className = "", children, type = "button", ...rest },
  ref
) {
  const cls = ["ui-btn", `ui-btn--${variant}`, `ui-btn--${size}`, block && "ui-btn--block", className].filter(Boolean).join(" ");
  return (
    <button
      ref={ref}
      type={type}
      className={cls}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-loading={loading || undefined}
      {...rest}
    >
      {loading && <span className="ui-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
});
