// tone: neutral | accent | success | warn | danger
export function Badge({ tone = "neutral", className = "", children, ...rest }) {
  const cls = ["ui-badge", tone !== "neutral" && `ui-badge--${tone}`, className].filter(Boolean).join(" ");
  return (
    <span className={cls} {...rest}>
      {children}
    </span>
  );
}
