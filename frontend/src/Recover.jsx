import { useEffect, useId, useRef, useState } from "react";
import { api } from "./api";
import { Lockup } from "./brand/Logo.jsx";
import LoginAside from "./login/Aside.jsx";
import { Field, FieldMessage, PasswordInput, StrengthMeter, SubmitButton } from "./login/parts.jsx";
import { MIN_PASSWORD_LENGTH, scorePassword } from "./login/passwordStrength.js";
import { useMediaQuery } from "./login/hooks.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const rise = (i) => ({ "--i": i });
const networkMessage = "Cannot reach the server. Check your connection and try again.";

// Password recovery, on the login screen's layout.
//   mode "forgot"  /forgot-password        ask for the email, then say the link was sent
//   mode "reset"   /reset-password?token=  choose the new password
export default function Recover({ mode }) {
  const uid = useId().replace(/:/g, "");
  const id = (k) => `${uid}-${k}`;
  const wide = useMediaQuery("(min-width: 960px)");
  const reset = mode === "reset";

  // The token is read once and then taken out of the address bar (it must not stay in history or in a screenshot)
  const [token] = useState(() => (reset ? new URLSearchParams(window.location.search).get("token") || "" : ""));
  useEffect(() => {
    if (reset && window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }, [reset]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [caps, setCaps] = useState(false);
  const [errors, setErrors] = useState({});
  const [phase, setPhase] = useState("idle"); // idle | loading | done
  const [notice, setNotice] = useState("");
  const emailRef = useRef(null);
  const passRef = useRef(null);
  const againRef = useRef(null);
  const strength = scorePassword(password);
  const busy = phase === "loading";

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const errs = {};
    if (!reset) {
      if (!email.trim()) errs.email = "Enter your email.";
      else if (!EMAIL_RE.test(email.trim())) errs.email = "Enter a valid email address.";
    } else {
      if (!password) errs.password = "Choose a new password.";
      else if (password.length < MIN_PASSWORD_LENGTH) errs.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
      if (!errs.password && again !== password) errs.again = "The two passwords do not match.";
    }
    if (Object.keys(errs).length) {
      setErrors(errs);
      (errs.email ? emailRef : errs.password ? passRef : againRef).current?.focus();
      return;
    }
    setErrors({});
    setPhase("loading");
    try {
      const res = reset ? await api.resetPassword(token, password) : await api.forgotPassword(email.trim());
      setNotice(res.message);
      setPhase("done");
    } catch (err) {
      setPhase("idle");
      setErrors({ form: err instanceof TypeError ? networkMessage : err.message, expired: reset && err.status === 400 });
    }
  };

  let title;
  let lead;
  if (reset) {
    title = phase === "done" ? "Password updated." : token ? "Choose a new password." : "This link is incomplete.";
    lead = phase === "done" ? notice : token ? "Pick something you have not used here before." : "Open the link from your email again, or ask for a new one.";
  } else {
    title = phase === "done" ? "Check your email." : "Forgot your password?";
    lead = phase === "done" ? notice : "Enter your email and we will send you a link to choose a new one.";
  }

  return (
    <div className="login" data-phase="idle">
      <section className="login__side">
        <header role="banner" className="login__head rise" style={rise(0)}>
          <a href="/" aria-label="Back to the start"><Lockup variant="full" size="lg" /></a>
        </header>

        <main className="login__main">
          <div className="login__col">
            <h1 className="login__title display rise" style={rise(1)} data-recover-title>
              <span className="login__titletext" data-active="true">{title}</span>
            </h1>
            <p className="login__sub rise" style={rise(2)} role={phase === "done" ? "status" : undefined}>{lead}</p>

            {phase !== "done" && (reset ? !!token : true) && (
              <form className="login__form" onSubmit={submit} noValidate aria-label={reset ? "Choose a new password" : "Request a password reset link"}>
                <div className="rise" style={rise(3)}>
                  {!reset && (
                    <Field id={id("email")} label="Email" error={errors.email}>
                      <input
                        ref={emailRef}
                        id={id("email")}
                        className="ui-input ui-input--lg login__input"
                        type="email"
                        inputMode="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        autoComplete="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        autoFocus
                        aria-invalid={errors.email ? true : undefined}
                        aria-describedby={errors.email ? id("email-err") : undefined}
                      />
                    </Field>
                  )}
                  {reset && (
                    <>
                      <div className="login__row">
                        <div className="ui-field">
                          <label className="ui-field__label" htmlFor={id("password")}>New password</label>
                          <PasswordInput
                            id={id("password")}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            autoComplete="new-password"
                            placeholder="At least 8 characters"
                            invalid={!!errors.password}
                            describedBy={[errors.password && id("password-err"), id("strength")].filter(Boolean).join(" ")}
                            onCapsChange={setCaps}
                            inputRef={passRef}
                            autoFocus
                          />
                          <FieldMessage id={id("caps")} tone="hint" icon="capsLock">{caps ? "Caps Lock is on" : null}</FieldMessage>
                          <FieldMessage id={id("password-err")} tone="error">{errors.password}</FieldMessage>
                          <StrengthMeter score={strength.score} label={strength.label} id={id("strength")} />
                        </div>
                      </div>
                      <div className="login__row">
                        <div className="ui-field">
                          <label className="ui-field__label" htmlFor={id("again")}>Repeat the new password</label>
                          <PasswordInput
                            id={id("again")}
                            value={again}
                            onChange={(e) => setAgain(e.target.value)}
                            autoComplete="new-password"
                            placeholder="Type it once more"
                            invalid={!!errors.again}
                            describedBy={errors.again ? id("again-err") : undefined}
                            onCapsChange={setCaps}
                            inputRef={againRef}
                          />
                          <FieldMessage id={id("again-err")} tone="error">{errors.again}</FieldMessage>
                        </div>
                      </div>
                    </>
                  )}
                  <FieldMessage id={id("form-err")} tone="error">{errors.form}</FieldMessage>
                  {errors.expired && (
                    <p className="login__note"><a className="login__link" href="/forgot-password">Ask for a new link</a></p>
                  )}
                </div>
                <div className="rise" style={rise(4)}>
                  <SubmitButton state={busy ? "loading" : "idle"}>{reset ? "Change password" : "Send reset link"}</SubmitButton>
                </div>
              </form>
            )}

            {reset && !token && phase !== "done" && (
              <p className="login__note"><a className="login__link" href="/forgot-password">Ask for a new link</a></p>
            )}

            <p className="login__back rise" style={rise(5)}>
              <a className="login__link" href="/">{phase === "done" && reset ? "Log in" : "Back to log in"}</a>
            </p>
          </div>
        </main>

        <footer role="contentinfo" className="login__foot rise" style={rise(6)}>
          By continuing you agree to the Terms and Privacy Policy
        </footer>
      </section>

      {wide && <LoginAside />}
    </div>
  );
}
