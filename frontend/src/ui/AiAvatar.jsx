import { toneIndex } from "./avatarTone.js";

// The AI's avatar: a small filled circle with the persona's initial (no robot icon).
// `tone` (default true) colours it from the name, so each persona keeps its own colour.
export function AiAvatar({ name = "", size = 20, tone = false, className = "" }) {
  const initial = (name.trim()[0] || "A").toUpperCase();
  const style = { "--ai-avatar-s": `${size}px` };
  if (tone) style["--ai-avatar-bg"] = `var(--avatar-${toneIndex(name)})`;
  return (
    <span className={["ui-ai-avatar", className].filter(Boolean).join(" ")} data-tone={tone || undefined} style={style} aria-hidden="true">
      {initial}
    </span>
  );
}
