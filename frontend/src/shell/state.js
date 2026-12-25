import { useCallback, useEffect } from "react";
import { useState } from "react";
import { useKeyboardShortcut, useMediaQuery, usePanelSize, usePersistedFlag, useVisualViewport } from "./hooks.js";

// Breakpoints
export const BP_SIDEBAR_INLINE = 1024; // >= : sidebar is a column. below: left drawer (a tablet keeps the whole width for the chat)
export const BP_MEMORY_INLINE = 1200; // >= : memory is a column. below: sheet from the right
// Persisted localStorage keys
export const KEYS = {
  sidebarWidth: "shell:sidebar-w",
  memoryWidth: "shell:memory-w",
  sidebarCollapsed: "shell:sidebar-collapsed",
  memoryOpen: "shell:memory-open",
};

// All shell state in one hook, so the screen (top bar buttons) and <Shell> share it.
export function useShellState({ hasMemory = true } = {}) {
  useVisualViewport();
  const sidebarInline = useMediaQuery(`(min-width: ${BP_SIDEBAR_INLINE}px)`);
  const memoryInline = useMediaQuery(`(min-width: ${BP_MEMORY_INLINE}px)`);
  const sidebarSize = usePanelSize(KEYS.sidebarWidth, 280, 232, 360);
  const memorySize = usePanelSize(KEYS.memoryWidth, 340, 280, 480);
  const [sidebarCollapsed, setSidebarCollapsed] = usePersistedFlag(KEYS.sidebarCollapsed, false);
  const [memoryOpen, setMemoryOpen] = usePersistedFlag(KEYS.memoryOpen, true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Overlays never outlive their breakpoint.
  useEffect(() => { if (sidebarInline) setDrawerOpen(false); }, [sidebarInline]);
  useEffect(() => { if (memoryInline) setSheetOpen(false); }, [memoryInline]);
  useEffect(() => { if (!hasMemory) setSheetOpen(false); }, [hasMemory]);

  const toggleSidebar = useCallback(() => {
    if (sidebarInline) setSidebarCollapsed((c) => !c);
    else {
      setSheetOpen(false);
      setDrawerOpen((o) => !o);
    }
  }, [sidebarInline, setSidebarCollapsed]);

  const toggleMemory = useCallback(() => {
    if (!hasMemory) return;
    if (memoryInline) setMemoryOpen((o) => !o);
    else {
      setDrawerOpen(false);
      setSheetOpen((o) => !o);
    }
  }, [hasMemory, memoryInline, setMemoryOpen]);

  useKeyboardShortcut("b", toggleSidebar);
  useKeyboardShortcut(".", toggleMemory);

  return {
    sidebarInline,
    memoryInline,
    sidebarSize,
    memorySize,
    sidebarCollapsed,
    setSidebarCollapsed,
    memoryOpen,
    drawerOpen,
    setDrawerOpen,
    sheetOpen,
    setSheetOpen,
    hasMemory,
    // what the user currently sees
    sidebarVisible: sidebarInline ? !sidebarCollapsed : drawerOpen,
    memoryVisible: hasMemory && (memoryInline ? memoryOpen : sheetOpen),
    toggleSidebar,
    toggleMemory,
    closeOverlays: () => {
      setDrawerOpen(false);
      setSheetOpen(false);
    },
  };
}
