export function Kbd({ className = "", children, ...rest }) {
  return (
    <kbd className={["kbd", className].filter(Boolean).join(" ")} {...rest}>
      {children}
    </kbd>
  );
}
