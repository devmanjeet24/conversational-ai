import { forwardRef } from "react";

// `label` is required: it is the accessible name (icon-only buttons have no visible text).
// variant: ghost (default) | primary      size: sm 28 | md 32 (default) | lg 36
export const IconButton = forwardRef(function IconButton(
  { label, variant = "ghost", size = "md", outline = false, className = "", children, type = "button", ...rest },
  ref
) {
  const cls = [
    "ui-iconbtn",
    variant === "primary" && "ui-iconbtn--primary",
    size !== "md" && `ui-iconbtn--${size}`,
    outline && "ui-iconbtn--outline",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <button ref={ref} type={type} className={cls} aria-label={label} {...rest}>
      {children}
    </button>
  );
});
