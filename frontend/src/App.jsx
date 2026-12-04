import { useAuth } from "./auth.jsx";
import Login from "./Login.jsx";
import Chat from "./Chat.jsx";
import Styleguide from "./Styleguide.jsx";
import ShellSkeleton from "./shell/ShellSkeleton.jsx";

export default function App() {
  const { user, loading } = useAuth();
  // Temporary design-system page (no login needed)
  if (window.location.pathname.replace(/\/$/, "") === "/styleguide") return <Styleguide />;
  if (loading) return <ShellSkeleton />;
  return user ? <Chat /> : <Login />;
}
