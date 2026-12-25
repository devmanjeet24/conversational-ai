import { useState } from "react";
import { toneIndex } from "./avatarTone.js";

const initialOf = (name = "") => (name.trim()[0] || "?").toUpperCase();

// size: sm(24) | md(32) | lg(40). Shows the image if it loads, otherwise the initial on a warm tone hashed from the name.
export function Avatar({ src, name = "", size = "md", online = false, className = "" }) {
  const [broken, setBroken] = useState(false);
  const cls = ["ui-avatar", `ui-avatar--${size}`, className].filter(Boolean).join(" ");
  const showImg = src && !broken;
  return (
    <span className={cls} role="img" aria-label={name || "User"} data-tone={showImg ? undefined : "true"} style={showImg ? undefined : { "--avatar-bg": `var(--avatar-${toneIndex(name)})` }}>
      {showImg ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : initialOf(name)}
      {online && <span className="ui-avatar__status" />}
    </span>
  );
}
