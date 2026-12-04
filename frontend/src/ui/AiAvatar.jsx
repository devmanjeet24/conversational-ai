// The AI's avatar: a small filled circle with the persona's initial (no robot icon).
export function AiAvatar({ name = "", size = 20, className = "" }) {
  const initial = (name.trim()[0] || "A").toUpperCase();
  return (
    <span
      className={["ui-ai-avatar", className].filter(Boolean).join(" ")}
      style={{ "--ai-avatar-s": `${size}px` }}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}
