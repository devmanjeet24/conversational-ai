import "../chatStyles.js";
import { Lockup } from "../brand/Logo.jsx";
import Shell from "./Shell.jsx";
import { useShellState } from "./state.js";
import { MessagesSkeleton, SidebarSkeleton, Skeleton } from "./Skeleton.jsx";

// First paint while the session is being restored: the real shell with skeleton content.
export default function ShellSkeleton() {
  const shell = useShellState({ hasMemory: false });
  const sidebar = (
    <div className="sb">
      <div className="sb-top">
        <div className="sb-head"><Lockup variant="full" /></div>
        <Skeleton h={36} r="var(--r-md)" />
        <Skeleton h={36} r="var(--r-md)" />
        <Skeleton h={28} r="var(--r-md)" />
      </div>
      <div className="sb-scroll"><SidebarSkeleton /></div>
    </div>
  );
  const rail = <span className="rail__mark"><Skeleton w={24} h={24} /></span>;
  return (
    <Shell shell={shell} sidebar={sidebar} rail={rail} memory={null}>
      <header className="topbar">
        <Skeleton w={32} h={32} r="var(--r-md)" />
        <span className="topbar-title"><Skeleton w="30%" h={16} /></span>
      </header>
      <div className="pane">
        <div className="messages"><MessagesSkeleton /></div>
      </div>
    </Shell>
  );
}
