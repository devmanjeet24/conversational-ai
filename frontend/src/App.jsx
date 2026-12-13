import { useAuth } from "./auth.jsx";
import Login from "./Login.jsx";
import { lazy, Suspense } from "react";
const Chat = lazy(() => import("./Chat.jsx"));
// The design-system page is for developers only: it exists in `npm run dev` and in builds made with VITE_STYLEGUIDE=1 (the e2e tests),
// and is left out of the normal production build entirely.
const SHOW_STYLEGUIDE = import.meta.env.DEV || import.meta.env.VITE_STYLEGUIDE === "1";
const Styleguide = SHOW_STYLEGUIDE ? lazy(() => import("./Styleguide.jsx")) : null;
const ShellSkeleton = lazy(() => import("./shell/ShellSkeleton.jsx"));
import { useSkeleton } from "./hooks.js";
import { NotFound } from "./status/StatusPage.jsx";
import { parseRoute } from "./route.js";
import Recover from "./Recover.jsx";
import Verify from "./Verify.jsx";
import SharedChat from "./shared/SharedChat.jsx";

export default function App() {
  const { user, loading } = useAuth();
  const showShellSkel = useSkeleton(loading); // fast session restore shows nothing; slow shows the shell skeleton for >= 300ms
  // Temporary design-system page (no login needed)
  if (SHOW_STYLEGUIDE && window.location.pathname.replace(/\/$/, "") === "/styleguide") return <Suspense fallback={null}><Styleguide /></Suspense>;
  // Only "/", "/c/<id>" and "/settings" (and the dev-only styleguide above) exist; any other path is a 404
  const route = parseRoute(window.location.pathname);
  if (route.kind === "notfound") return <NotFound />;
  // Password recovery is for people who cannot log in, so it shows whether or not a session exists
  if (route.kind === "forgot" || route.kind === "reset") return <Recover mode={route.kind} />;
  // A shared chat is for anyone who has the link: no login, whatever the session
  if (route.kind === "shared") return <SharedChat token={route.token} />;
  // The confirm-your-email link works with or without a session (people open it on their phone)
  if (route.kind === "verify") return <Verify mode="link" />;
  if (showShellSkel) return <Suspense fallback={null}><ShellSkeleton /></Suspense>;
  if (loading) return null;
  if (user?.needs_verification) return <Verify mode="gate" />;
  return user ? <Suspense fallback={null}><Chat /></Suspense> : <Login />;
}
