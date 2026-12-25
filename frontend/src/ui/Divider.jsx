// Plain line, vertical line, or a line with a centred label.
export function Divider({ vertical = false, children, className = "" }) {
  if (children) {
    return (
      <div className={["ui-divider--label", className].filter(Boolean).join(" ")} role="separator">
        {children}
      </div>
    );
  }
  const cls = ["ui-divider", vertical && "ui-divider--vertical", className].filter(Boolean).join(" ");
  return <hr className={cls} aria-orientation={vertical ? "vertical" : undefined} />;
}
