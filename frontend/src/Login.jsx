import { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "./auth.jsx";
import { Lockup } from "./brand/Logo.jsx";
import { Icon } from "./ui";
import { prefersReducedMotion } from "./motion.js";
import { Collapse, Field, FieldMessage, GoogleSignIn, PasswordInput, StrengthMeter, SubmitButton } from "./login/parts.jsx";
import LoginAside from "./login/Aside.jsx";
import { MIN_PASSWORD_LENGTH, scorePassword } from "./login/passwordStrength.js";
import { useMediaQuery } from "./login/hooks.js";

const TITLES = { login: "Welcome back.", signup: "Create your account." };
const PERKS = [["users", "Remembers people and plans"], ["clock", "Pick up any chat later"], ["shield", "Private by default"]];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rise = (i) => ({ "--i": i });

export default function Login() {
  const { login, register, googleLogin } = useAuth();
  const uid = useId().replace(/:/g, "");
  const wide = useMediaQuery("(min-width: 1024px)");
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState({});
  const [caps, setCaps] = useState(false);
  const [phase, setPhase] = useState("idle"); // idle | loading | success | leaving
  const formRef = useRef(null);
  const emailRef = useRef(null);
  const passRef = useRef(null);
  const isSignup = mode === "signup";
  const busy = phase !== "idle";
  const strength = scorePassword(password);
  const id = (k) => `${uid}-${k}`;

  const shake = () => {
    const f = formRef.current;
    if (!f || prefersReducedMotion()) return;
    f.classList.remove("is-shaking");
    void f.offsetWidth; // restart the animation
    f.classList.add("is-shaking");
  };

  const fail = (errs, focusEl) => {
    setErrors(errs);
    setPhase("idle");
    shake();
    focusEl?.focus();
  };

  // Plays the success state (check draws itself), then the screen leaves, then the app swaps.
  const succeed = async (commit) => {
    setPhase("success");
    const fast = prefersReducedMotion();
    await sleep(fast ? 120 : 520); // 300ms draw + a short hold
    setPhase("leaving");
    await sleep(fast ? 0 : 220);
    commit();
  };

  const toMessage = (e) => {
    const msg = e?.message || "Something went wrong.";
    if (e instanceof TypeError) return { form: "Cannot reach the server. Check your connection and try again." };
    if (/already exists/i.test(msg)) return { email: msg };
    if (/incorrect/i.test(msg)) return { password: msg };
    return { form: msg };
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const errs = {};
    if (!email.trim()) errs.email = "Enter your email.";
    else if (!EMAIL_RE.test(email.trim())) errs.email = "Enter a valid email address.";
    if (!password) errs.password = isSignup ? "Choose a password." : "Enter your password.";
    else if (isSignup && password.length < MIN_PASSWORD_LENGTH) errs.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    if (Object.keys(errs).length) return fail(errs, errs.email ? emailRef.current : passRef.current);

    setErrors({});
    setPhase("loading");
    try {
      const commit = isSignup
        ? await register(email.trim(), password, name.trim(), { defer: true })
        : await login(email.trim(), password, { defer: true });
      await succeed(commit);
    } catch (err) {
      const m = toMessage(err);
      fail(m, m.email ? emailRef.current : m.password ? passRef.current : null);
    }
  };

  const onGoogle = async (credential) => {
    if (busy) return;
    setErrors({});
    setPhase("loading");
    try {
      await succeed(await googleLogin(credential, { defer: true }));
    } catch (err) {
      fail(toMessage(err));
    }
  };

  const switchMode = (next) => {
    if (next === mode || busy) return;
    setMode(next);
    setErrors({});
  };

  // Tabs: roving tabindex + arrow keys
  const onTabKey = (e) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next = e.key === "Home" || e.key === "ArrowLeft" ? "login" : "signup";
    switchMode(next);
    document.getElementById(id(`tab-${next}`))?.focus();
  };

  useEffect(() => {
    const f = formRef.current;
    const clear = (ev) => ev.animationName === "login-shake" && f.classList.remove("is-shaking");
    f?.addEventListener("animationend", clear);
    return () => f?.removeEventListener("animationend", clear);
  }, []);

  const label = isSignup ? "Create account" : "Log in";

  return (
    <div className="login" data-phase={phase}>
      <section className="login__side">
        <header role="banner" className="login__head rise" style={rise(0)}>
          <Lockup variant="full" size="lg" intro />
        </header>

        <main className="login__main">
          <div className="login__col">
            <h1 className="login__title display rise" style={rise(1)}>
              {Object.entries(TITLES).map(([k, text]) => (
                <span key={k} className="login__titletext" data-active={mode === k} aria-hidden={mode === k ? undefined : true}>
                  {text}
                </span>
              ))}
            </h1>
            <p className="login__sub display rise" style={rise(2)}>Chats that <em className="login__em">remember</em> what matters.</p>

            <div className="login__tabs rise" style={rise(3)} role="tablist" aria-label="Log in or sign up" onKeyDown={onTabKey} data-mode={mode}>
              <span className="login__pill" aria-hidden="true" />
              {[["login", "Log in"], ["signup", "Sign up"]].map(([k, text]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  id={id(`tab-${k}`)}
                  aria-selected={mode === k}
                  aria-controls={id("panel")}
                  tabIndex={mode === k ? 0 : -1}
                  className="login__tab"
                  onClick={() => switchMode(k)}
                >
                  {text}
                </button>
              ))}
            </div>

            <div className="login__social rise" style={rise(4)}>
              <GoogleSignIn onCredential={onGoogle} onError={(m) => setErrors({ form: m })} disabled={busy} />
              <div className="login__or" role="separator"><span>or</span></div>
            </div>

            <form ref={formRef} className="login__form" id={id("panel")} aria-labelledby={id(`tab-${mode}`)} onSubmit={submit} noValidate>
              <div className="rise" style={rise(5)}>
                <Collapse open={isSignup}>
                  <Field id={id("name")} label="Name" error={null}>
                    <input
                      id={id("name")}
                      className="ui-input ui-input--lg login__input"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                      autoComplete="name"
                    />
                  </Field>
                </Collapse>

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

                <div className="login__row">
                  <div className="ui-field">
                    <label className="ui-field__label" htmlFor={id("password")}>Password</label>
                    <PasswordInput
                      id={id("password")}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={isSignup ? "new-password" : "current-password"}
                      placeholder={isSignup ? "At least 8 characters" : "Your password"}
                      invalid={!!errors.password}
                      describedBy={[errors.password && id("password-err"), caps && id("caps"), isSignup && id("strength")].filter(Boolean).join(" ") || undefined}
                      onCapsChange={setCaps}
                      inputRef={passRef}
                    />
                    {!isSignup && (
                      <p className="login__forgot">
                        <a className="login__link" href="/forgot-password">Forgot password?</a>
                      </p>
                    )}
                    <FieldMessage id={id("caps")} tone="hint" icon="capsLock">{caps ? "Caps Lock is on" : null}</FieldMessage>
                    <FieldMessage id={id("password-err")} tone="error">{errors.password}</FieldMessage>
                    <Collapse open={isSignup}>
                      <StrengthMeter score={strength.score} label={strength.label} id={id("strength")} />
                    </Collapse>
                  </div>
                </div>

                <FieldMessage id={id("form-err")} tone="error">{errors.form}</FieldMessage>
              </div>

              <div className="rise" style={rise(6)}>
                <SubmitButton state={phase === "leaving" ? "success" : phase}>{label}</SubmitButton>
                <p className="login__privacy">
                  <Icon name="shield" size={14} />
                  <span>Your memory stays private. Delete anytime.</span>
                </p>
              </div>
            </form>

            <ul className="login__perks rise" style={rise(7)} aria-label="Why people use it">
              {PERKS.map(([icon, text]) => (
                <li key={text}>
                  <Icon name={icon} size={16} />
                  <span>{text}</span>
                </li>
              ))}
            </ul>

          </div>
        </main>

        <footer role="contentinfo" className="login__foot rise" style={rise(8)}>
          By continuing you agree to the Terms and Privacy Policy
        </footer>
      </section>

      {wide && <LoginAside />}
    </div>
  );
}
