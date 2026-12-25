import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { useAuth } from "./auth.jsx";
import { Lockup } from "./brand/Logo.jsx";
import LoginAside from "./login/Aside.jsx";
import { FieldMessage, SubmitButton } from "./login/parts.jsx";
import { useMediaQuery } from "./login/hooks.js";
import { Button } from "./ui";

const rise = (i) => ({ "--i": i });
const networkMessage = "Cannot reach the server. Check your connection and try again.";
const COOLDOWN = 30; // seconds between "send again" clicks

// Email confirmation, on the login screen's layout.
//   mode "link"  /verify-email?token=   the link from the email: confirms the address, then says so
//   mode "gate"  shown instead of the app to a logged-in account that has not confirmed yet
export default function Verify({ mode }) {
  const { user, logout, updateUser } = useAuth();
  const wide = useMediaQuery("(min-width: 960px)");
  const gate = mode === "gate";

  // The token is read once and then taken out of the address bar (it must not stay in history)
  const [token] = useState(() => (gate ? "" : new URLSearchParams(window.location.search).get("token") || ""));
  useEffect(() => {
    if (!gate && window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }, [gate]);

  const [phase, setPhase] = useState(gate ? "idle" : token ? "loading" : "missing"); // idle | loading | done | missing | failed
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [wait, setWait] = useState(0);
  const [sent, setSent] = useState("");
  const asked = useRef(false);

  // Refresh who I am: once the email is confirmed (here or on another device) needs_verification turns false and the app opens
  const refresh = useCallback(async () => {
    try {
      const me = await api.me();
      updateUser(me);
      return me;
    } catch {
      return null;
    }
  }, [updateUser]);

  // The link: confirm once (guarded, so React's double effect in development cannot spend the token twice)
  useEffect(() => {
    if (gate || !token || asked.current) return;
    asked.current = true;
    api
      .verifyEmail(token)
      .then(async (res) => {
        setNotice(res.message);
        setPhase("done");
        if (user) await refresh(); // logged in on this device: the app unlocks
      })
      .catch((err) => {
        setPhase("failed");
        setError(err instanceof TypeError ? networkMessage : err.message);
      });
  }, [gate, token]); // eslint-disable-line react-hooks/exhaustive-deps

  // The gate: when the person comes back to this tab (after opening the link on the same computer) check again by itself
  useEffect(() => {
    if (!gate) return;
    const onShow = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
    };
  }, [gate, refresh]);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const resend = async () => {
    setError("");
    setSent("");
    try {
      const res = await api.resendVerification();
      setSent(res.message);
      setWait(COOLDOWN);
    } catch (err) {
      setError(err instanceof TypeError ? networkMessage : err.message);
    }
  };

  const check = async (e) => {
    e.preventDefault();
    setError("");
    setChecking(true);
    const me = await refresh();
    setChecking(false);
    if (me && me.needs_verification) setError("Not confirmed yet. Open the link in the email, then try again.");
  };

  let title;
  let lead;
  if (gate) {
    title = "Confirm your email.";
    lead = `We sent a link to ${user?.email}. Open it to start using the app. It can take a minute to arrive; look in spam too.`;
  } else if (phase === "loading") {
    title = "Confirming your email.";
    lead = "One moment.";
  } else if (phase === "done") {
    title = "Email confirmed.";
    lead = notice;
  } else if (phase === "failed") {
    title = "This link did not work.";
    lead = error;
  } else {
    title = "This link is incomplete.";
    lead = "Open the link from your email again, or log in and ask for a new one.";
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
            <p className="login__sub rise" style={rise(2)} role="status">{lead}</p>

            {gate && (
              <>
                <form className="login__form" onSubmit={check} noValidate aria-label="Check that the email is confirmed">
                  <div className="rise" style={rise(3)}>
                    <FieldMessage id="verify-err" tone="error">{error}</FieldMessage>
                    {sent && <p className="login__note" role="status">{sent}</p>}
                  </div>
                  <div className="rise" style={rise(4)}>
                    <SubmitButton state={checking ? "loading" : "idle"}>I have confirmed it</SubmitButton>
                  </div>
                </form>
                <div className="rise verify__more" style={rise(5)}>
                  <Button variant="ghost" onClick={resend} disabled={wait > 0}>
                    {wait > 0 ? `Send the email again (${wait}s)` : "Send the email again"}
                  </Button>
                  <Button variant="ghost" onClick={logout}>Log out</Button>
                </div>
              </>
            )}

            {!gate && phase === "failed" && <p className="login__note"><a className="login__link" href="/">Log in to ask for a new link</a></p>}
            {!gate && phase !== "loading" && (
              <p className="login__back rise" style={rise(5)}>
                <a className="login__link" href="/">{phase === "done" ? "Continue" : "Back to log in"}</a>
              </p>
            )}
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
