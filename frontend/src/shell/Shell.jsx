import { useRef, useState } from "react";
import ResizeHandle from "./ResizeHandle.jsx";
import { useFocusTrap, useInertWhile, useSwipeToClose, useWindowWidth } from "./hooks.js";

const MAIN_MIN = 360; // the chat column never gets narrower than this when resizing

// App shell: [sidebar][main][memory] on a CSS grid. Inline panels are resizable and collapsible
// (grid-template-columns animates). Below the breakpoints they become a drawer (left) / sheet (right).
//   shell : the object from useShellState()
//   sidebar / rail : full sidebar content, and the 56px rail content
//   memory : memory panel content, or null when there is none (the column is then 0)
export default function Shell({ shell, sidebar, rail, memory, children }) {
  const rootRef = useRef(null);
  const sbRef = useRef(null);
  const memRef = useRef(null);
  const mainRef = useRef(null);
  const skipRef = useRef(null);
  const winW = useWindowWidth();
  const [resizing, setResizing] = useState(false);

  const { sidebarInline, memoryInline, sidebarSize, memorySize, sidebarCollapsed, memoryOpen, drawerOpen, sheetOpen, hasMemory } = shell;
  const drawerActive = !sidebarInline && drawerOpen;
  const sheetActive = !memoryInline && hasMemory && sheetOpen;
  const overlayOpen = drawerActive || sheetActive;

  // widths (px). The chat column keeps at least MAIN_MIN.
  const memTrack = memoryInline && hasMemory && memoryOpen ? memorySize.size : 0;
  const sbRail = sidebarInline && sidebarCollapsed;
  const sbMax = Math.max(sidebarSize.min, Math.min(sidebarSize.max, winW - memTrack - MAIN_MIN));
  const sbW = Math.min(sidebarSize.size, sbMax);
  const memMax = Math.max(memorySize.min, Math.min(memorySize.max, winW - (sidebarInline ? (sbRail ? 56 : sbW) : 0) - MAIN_MIN));
  const memW = Math.min(memorySize.size, memMax);

  const sbTrack = !sidebarInline ? 0 : sbRail ? 56 : sbW;
  const memTrackNow = memoryInline && hasMemory && memoryOpen ? memW : 0;

  useFocusTrap(sbRef, drawerActive, () => shell.setDrawerOpen(false));
  useFocusTrap(memRef, sheetActive, () => shell.setSheetOpen(false));
  // Behind an open overlay: the chat column and skip link (plus an inline sidebar when the memory sheet is open).
  // A closed overlay is already inert on its own.
  useInertWhile([mainRef, skipRef, ...(sheetActive && sidebarInline ? [sbRef] : [])], overlayOpen);
  useSwipeToClose(sbRef, { side: "left", enabled: drawerActive, onClose: () => shell.setDrawerOpen(false) });
  useSwipeToClose(memRef, { side: "right", enabled: sheetActive, onClose: () => shell.setSheetOpen(false) });

  const sbHidden = sidebarInline ? false : !drawerOpen; // closed drawer: not focusable
  const memHidden = memoryInline ? !(hasMemory && memoryOpen) : !sheetActive;

  const skip = (e) => {
    e.preventDefault();
    (document.getElementById("message-input") || mainRef.current)?.focus();
  };

  return (
    <div
      ref={rootRef}
      className="shell"
      data-sb-mode={sidebarInline ? "inline" : "drawer"}
      data-mem-mode={memoryInline ? "inline" : "sheet"}
      data-rail={sbRail || undefined}
      data-resizing={resizing || undefined}
      style={{
        "--sb-track": `${sbTrack}px`,
        "--mem-track": `${memTrackNow}px`,
        "--sb-full": sidebarInline ? `${sbW}px` : "min(86vw, 320px)",
        "--mem-full": memoryInline ? `${memW}px` : "min(92vw, 400px)",
      }}
    >
      <a ref={skipRef} className="skip-link" href="#message-input" onClick={skip}>Skip to message box</a>

      <nav ref={sbRef} className="panel panel--sidebar" aria-label="Chats" data-open={sidebarInline ? !sbRail : drawerOpen} tabIndex={-1} inert={sbHidden ? "" : undefined} aria-hidden={sbHidden || undefined}>
        <div className="panel__clip">
          <div className="panel__full" inert={sbRail ? "" : undefined} aria-hidden={sbRail || undefined}>{sidebar}</div>
          {sidebarInline && (
            <div className="panel__rail" inert={sbRail ? undefined : ""} aria-hidden={!sbRail || undefined}>{rail}</div>
          )}
        </div>
        {sidebarInline && !sbRail && (
          <ResizeHandle
            edge="right"
            label="Resize sidebar"
            size={sbW}
            min={sidebarSize.min}
            max={sbMax}
            def={sidebarSize.def}
            onChange={sidebarSize.setSize}
            onReset={sidebarSize.reset}
            onDragChange={setResizing}
          />
        )}
      </nav>

      <main ref={mainRef} id="main" className="shell__main" tabIndex={-1}>{children}</main>

      <aside ref={memRef} className="panel panel--memory" aria-label="Memory" data-open={memoryInline ? memTrackNow > 0 : sheetActive} tabIndex={-1} inert={memHidden ? "" : undefined} aria-hidden={memHidden || undefined}>
        <div className="panel__clip">
          <div className="panel__full">{memory}</div>
        </div>
        {memoryInline && hasMemory && memoryOpen && (
          <ResizeHandle
            edge="left"
            label="Resize memory panel"
            size={memW}
            min={memorySize.min}
            max={memMax}
            def={memorySize.def}
            onChange={memorySize.setSize}
            onReset={memorySize.reset}
            onDragChange={setResizing}
          />
        )}
      </aside>

      <div className="shell__scrim" data-open={overlayOpen} onClick={shell.closeOverlays} aria-hidden="true" />
    </div>
  );
}
