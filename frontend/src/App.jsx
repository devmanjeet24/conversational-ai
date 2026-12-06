import { useAuth } from "./auth.jsx";
import Login from "./Login.jsx";
import { lazy, Suspense } from "react";
const Chat = lazy(() => import("./Chat.jsx"));
const Styleguide = lazy(() => import("./Styleguide.jsx"));
const ShellSkeleton = lazy(() => import("./shell/ShellSkeleton.jsx"));
import { useSkeleton } from "./hooks.js";
import { NotFound } from "./status/StatusPage.jsx";

export default function App() {
  const { user, loading } = useAuth();
  const showShellSkel = useSkeleton(loading); // fast session restore shows nothing; slow shows the shell skeleton for >= 300ms
  // Temporary design-system page (no login needed)
  if (window.location.pathname.replace(/\/$/, "") === "/styleguide") return <Suspense fallback={null}><Styleguide /></Suspense>;
  // Only "/" (and the styleguide above) exist; any other path is a 404
  if (window.location.pathname.replace(/\/$/, "") !== "") return <NotFound />;
  if (showShellSkel) return <Suspense fallback={null}><ShellSkeleton /></Suspense>;
  if (loading) return null;
  return user ? <Suspense fallback={null}><Chat /></Suspense> : <Login />;
}
