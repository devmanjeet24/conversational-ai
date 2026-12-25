import { useEffect, useRef, useState } from "react";
import { Icon, IconSwap } from "../ui";
import { useLatest } from "./hooks.js";

// Height-free show/hide: grid-template-rows 0fr -> 1fr plus opacity (no height jumps).
// `inert` keeps hidden fields out of the tab order and the accessibility tree.
export function Collapse({ open, inertWhenClosed = true, children }) {
  return (
    <div className="collapse" data-open={open}>
      <div className="collapse__inner" inert={!open && inertWhenClosed ? "" : undefined}>
        {children}
      </div>
    </div>
  );
}

// Label above the control, inline error below it (aria-live="polite", control gets aria-invalid).
export function Field({ id, label, error, children }) {
  return (
    <div className="login__row">
      <div className="ui-field">
        <label className="ui-field__label" htmlFor={id}>{label}</label>
        {children}
        <FieldMessage id={`${id}-err`} tone="error">{error}</FieldMessage>
      </div>
    </div>
  );
}

// A message under a field. The live region is always mounted so assistive tech announces new text.
export function FieldMessage({ id, tone = "error", icon = "alert", children }) {
  return (
    <div aria-live="polite" className="login__live">
      <Collapse open={!!children} inertWhenClosed={false}>
        {children && (
          <p className={`login__msg login__msg--${tone}`} id={id}>
            <Icon name={icon} size={14} />
            <span>{children}</span>
          </p>
        )}
      </Collapse>
    </div>
  );
}

// Password control with a show/hide eye (icon crossfade) and a caps-lock hint.
export function PasswordInput({ id, value, onChange, autoComplete, placeholder, invalid, describedBy, onCapsChange, inputRef, autoFocus }) {
  const [shown, setShown] = useState(false);
  const caps = useRef(false);
  const track = (e) => {
    const on = !!e.getModifierState?.("CapsLock");
    if (on !== caps.current) {
      caps.current = on;
      onCapsChange(on);
    }
  };
  return (
    <div className="login__control">
      <input
        ref={inputRef}
        id={id}
        className="ui-input ui-input--lg login__input"
        type={shown ? "text" : "password"}
        value={value}
        onChange={onChange}
        onKeyDown={track}
        onKeyUp={track}
        onBlur={() => {
          caps.current = false;
          onCapsChange(false);
        }}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoCapitalize="none"
        spellCheck={false}
        autoFocus={autoFocus}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
      />
      <button
        type="button"
        className="login__eye"
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        onClick={() => setShown((s) => !s)}
      >
        <IconSwap names={["eye", "eyeOff"]} active={shown ? "eyeOff" : "eye"} size="dense" />
      </button>
    </div>
  );
}

// 4 segments that fill with scaleX (160ms, staggered). Level colours: danger, warn, success.
export function StrengthMeter({ score, label, id }) {
  return (
    <div className="strength" data-level={score}>
      <div className="strength__bar" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="strength__seg" style={{ "--i": i }} data-on={score > i}>
            <span className="strength__fill" />
          </span>
        ))}
      </div>
      <span className="strength__label mono" id={id}>
        {label ? `Password strength: ${label}` : "Use at least 8 characters"}
      </span>
    </div>
  );
}

// Primary submit button. idle -> loading -> success.
// loading: label slides up and out while a 16px SVG spinner slides in (width unchanged).
// success: the spinner gives way to a check that draws itself (stroke-dashoffset, 300ms).
export function SubmitButton({ state, children }) {
  const busy = state !== "idle";
  return (
    <button
      type="submit"
      className="ui-btn ui-btn--primary ui-btn--block login__submit"
      data-state={state}
      disabled={busy}
      aria-busy={state === "loading" || undefined}
    >
      <span className="submit__label">{children}</span>
      <span className="submit__layer submit__spin" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none">
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="28 10" />
        </svg>
      </span>
      <span className="submit__layer submit__check" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none">
          <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
        </svg>
      </span>
      <span className="sr-only" role="status">{state === "loading" ? "Please wait" : state === "success" ? "Signed in" : ""}</span>
    </button>
  );
}

// "Continue with Google": our outline button, with Google's own sign-in button laid invisibly on
// top of it. The click goes to Google's real button, so the ID-token flow (and the backend) are
// unchanged. The visible button only appears once Google's script has loaded.
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";
export const googleEnabled = !!GOOGLE_CLIENT_ID;

function GoogleG() {
  return (
    <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true" focusable="false">
      <path className="g-blue" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
      <path className="g-green" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.7H.96v2.34A9 9 0 0 0 9 18z" />
      <path className="g-yellow" d="M3.96 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.28-1.72V4.94H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.06l3-2.34z" />
      <path className="g-red" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.94l3 2.34C4.67 5.16 6.66 3.58 9 3.58z" />
    </svg>
  );
}

export function GoogleSignIn({ onCredential, onError, disabled }) {
  const wrap = useRef(null);
  const host = useRef(null);
  const [ready, setReady] = useState(false);
  const cb = useRef(onCredential);
  cb.current = onCredential;

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    let ro;
    let cancelled = false;
    const draw = () => {
      if (cancelled || !window.google?.accounts?.id || !host.current || !wrap.current) return;
      const w = Math.max(200, Math.min(400, Math.round(wrap.current.offsetWidth)));
      host.current.replaceChildren();
      window.google.accounts.id.renderButton(host.current, { theme: "outline", size: "large", text: "continue_with", width: w, logo_alignment: "left" });
    };
    const init = () => {
      if (cancelled || !window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (resp) => cb.current(resp.credential) });
      draw();
      setReady(true);
      ro = new ResizeObserver(draw);
      ro.observe(wrap.current);
    };
    let script = document.getElementById("google-gsi");
    if (window.google?.accounts?.id) init();
    else {
      if (!script) {
        script = document.createElement("script");
        script.id = "google-gsi";
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        document.head.appendChild(script);
      }
      script.addEventListener("load", init);
      script.addEventListener("error", () => onError("Could not load Google Sign-In."));
    }
    return () => {
      cancelled = true;
      script?.removeEventListener("load", init);
      ro?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!GOOGLE_CLIENT_ID) {
    // Not wired up on this build (no VITE_GOOGLE_CLIENT_ID): same button, visibly disabled, with the reason on hover
    return (
      <div className="google" data-ready="true" data-unset="true">
        <button type="button" disabled className="ui-btn ui-btn--secondary ui-btn--block google__face" title="Google sign-in is not set up on this server">
          <GoogleG />
          Continue with Google
        </button>
      </div>
    );
  }
  return (
    <div className="google" ref={wrap} data-ready={ready} data-disabled={disabled || undefined}>
      <span className="ui-btn ui-btn--secondary ui-btn--block google__face" aria-hidden="true">
        <GoogleG />
        Continue with Google
      </span>
      <div className="google__host" ref={host} />
    </div>
  );
}
