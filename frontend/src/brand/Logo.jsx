import { useEffect, useRef, useState } from "react";
import { useGenerating } from "../state/generating.js";
import { prefersReducedMotion } from "../motion.js";

// ---------------------------------------------------------------------------------------------
// Mark: a rounded-square speech bubble outline on a 24x24 grid (1.75 stroke, radius 6, tail at the
// bottom-left) with ONE solid dot, slightly off-centre. "A conversation that remembers."
// Outline = currentColor, dot = var(--accent). The tail is its own path so it can wiggle.
// Geometry is identical to assets/brand/logo-mark.svg.
// ---------------------------------------------------------------------------------------------
const BODY = "M3 15V9a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v3a6 6 0 0 1-6 6H8";
const TAIL = "M3 15v6l5-3";

let introPlayed = false; // the dot intro plays once per page load

// live:  subscribe to the global generating state (the sidebar logo). The dot breathes while the AI
//        replies and settles smoothly (it finishes the current breath) when the reply ends.
// intro: play the one-time dot pop on first load.
export function LogoMark({ size = 24, live = false, intro = false, title, className = "" }) {
  const generating = useGenerating();
  const dotRef = useRef(null);
  const [phase, setPhase] = useState("idle"); // idle | breathing | stopping | settling
  const [playIntro] = useState(() => intro && !introPlayed);

  useEffect(() => {
    if (intro) introPlayed = true;
  }, [intro]);

  useEffect(() => {
    if (!live) return;
    if (generating) setPhase("breathing");
    else setPhase((p) => (p === "breathing" ? "stopping" : p));
  }, [generating, live]);

  // Stop smoothly: wait for the end of the current breath, then settle the opacity back to rest.
  useEffect(() => {
    if (phase !== "stopping") return;
    const dot = dotRef.current;
    if (!dot || prefersReducedMotion()) {
      setPhase("idle");
      return;
    }
    const next = () => setPhase("settling");
    dot.addEventListener("animationiteration", next, { once: true });
    const fallback = setTimeout(next, 1500);
    return () => {
      dot.removeEventListener("animationiteration", next);
      clearTimeout(fallback);
    };
  }, [phase]);

  const cls = ["logo-mark", live && "logo-mark--live", className].filter(Boolean).join(" ");
  return (
    <svg
      className={cls}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      data-intro={playIntro || undefined}
      data-phase={live ? phase : undefined}
      data-generating={live ? generating : undefined}
      onAnimationEnd={(e) => {
        if (e.animationName === "logo-settle") setPhase("idle");
      }}
    >
      <path className="logo-body" d={BODY} />
      <path className="logo-tail" d={TAIL} />
      <circle ref={dotRef} className="logo-dot" cx="13.25" cy="10.25" r="2" stroke="none" />
    </svg>
  );
}

// Wordmark: "Conversational" (Instrument Serif) + "AI" in Geist Mono inside a 1px tag, baseline-aligned.
export function Wordmark({ className = "" }) {
  return (
    <span className={["wordmark", className].filter(Boolean).join(" ")}>
      <span className="wordmark__name">Conversational</span>
      <span className="wordmark__tag">AI</span>
    </span>
  );
}

// Lockup = mark + wordmark, 0.4em (8px at md) apart.
//   variant "full"  : sidebar header, login page
//   variant "mark"  : collapsed sidebar rail, mobile top bar, favicon
//   size    "md"    : 20px wordmark (default)    "lg": 28px wordmark
export function Lockup({ variant = "full", size = "md", live = false, intro = false, className = "" }) {
  const cls = ["lockup", `lockup--${size}`, variant === "mark" && "lockup--mark", className].filter(Boolean).join(" ");
  return (
    <span className={cls} role="img" aria-label="Conversational AI">
      <LogoMark live={live} intro={intro} />
      {variant === "full" && <Wordmark />}
    </span>
  );
}
