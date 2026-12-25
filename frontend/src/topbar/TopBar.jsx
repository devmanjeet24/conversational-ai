import { useState } from "react";
import { AiAvatar, Icon, IconButton, Menu, Tooltip } from "../ui";
import { MEMORY_NOTE, MEMORY_TYPES, memoryItems as buildMemoryItems } from "../memoryTypes.js";
import { EXPORT_FORMATS, MEMORY_EXPORTS } from "./exportChat.js";
import TitleEditor from "./TitleEditor.jsx";
import { Skeleton } from "../shell/Skeleton.jsx";

const HINT_KEY = "cai_memory_hint";

// Chat top bar: [sidebar toggle] [title] ... [persona] [memory type] [Export] [memory panel].
// Under 900px (the main column's width) the two pills merge into one "Chat settings" button with the same choices.
export default function TopBar({
  shell, scrolled, hasChat, active, personas, persona, streaming, switching, mod,
  newPersona, newMemory, // what the next new chat will get (shown on the home screen, where there is no chat yet)
  onRename, onPersona, onMemory, onExport, onShare, onOpenSettings, onOpenShortcuts, onOpenPalette,
}) {
  const busy = switching || streaming;
  // First-run hint next to the memory toggle (shown until dismissed; the dismissal is remembered)
  const [hint, setHint] = useState(() => {
    try { return localStorage.getItem(HINT_KEY) !== "1"; } catch { return false; }
  });
  const dismissHint = () => {
    setHint(false);
    try { localStorage.setItem(HINT_KEY, "1"); } catch { /* private mode */ }
  };
  const home = !hasChat;
  const personaNow = home ? personas.find((p) => p.id === newPersona) : persona;
  const personaIdNow = home ? newPersona : active?.persona_id;
  const memoryIdNow = home ? newMemory : active?.memory_type;
  const memory = MEMORY_TYPES.find((m) => m.id === memoryIdNow) || MEMORY_TYPES[0];
  const showSidebarToggle = !shell.sidebarInline || shell.sidebarCollapsed;

  const personaItems = personas.map((p) => ({
    id: p.id,
    label: p.name,
    description: p.personality,
    icon: <AiAvatar name={p.name} size={20} tone />,
    checked: p.id === personaIdNow,
    onSelect: () => onPersona(p.id),
  }));
  const memoryItems = buildMemoryItems(memoryIdNow, onMemory);
  const note = MEMORY_NOTE;
  const settingsItems = [
    { type: "label", label: "Persona" },
    ...personaItems.map((i) => ({ ...i, icon: <AiAvatar name={i.label} size={18} tone /> })),
    { type: "separator" },
    { type: "label", label: "Memory type" },
    ...memoryItems,
  ];

  return (
    <header className="topbar" data-scrolled={scrolled ? "true" : "false"}>
      {showSidebarToggle && (
        <Tooltip content={`Open sidebar (${mod}B)`} side="bottom" align="start">
          <IconButton
            className="menu-btn side-toggle"
            label={shell.sidebarVisible ? "Close sidebar" : "Open sidebar"}
            aria-expanded={shell.sidebarVisible}
            aria-keyshortcuts="Control+B Meta+B"
            onClick={shell.toggleSidebar}
          >
            <Icon name="menu" size="bar" />
          </IconButton>
        </Tooltip>
      )}

      {hasChat ? (
        active ? (
          <TitleEditor id={active.id} title={active.title} onSave={(t) => onRename(active.id, t)} />
        ) : (
          <span className="tb-heading"><Skeleton w="40%" h={16} /></span>
        )
      ) : (
        <span className="tb-heading tb-heading--home" aria-hidden="true" />
      )}

      <span className="tb-actions">
        {(active || home) && (
          <>
            <Menu
              variant="listbox"
              label="Persona"
              className="tb-menu"
              align="end"
              items={personaItems}
              trigger={(p) => (
                <button {...p} type="button" className="tb-pill tb-pill--persona" disabled={busy} aria-label={`Persona: ${personaNow?.name || "Assistant"}`}>
                  <AiAvatar name={personaNow?.name} size={16} tone />
                  <span className="tb-pill__label">{personaNow?.name}</span>
                  <Icon name="chevronDown" />
                </button>
              )}
            />
            <Menu
              variant="listbox"
              label="Memory type"
              className="tb-menu"
              align="end"
              items={memoryItems}
              footer={note}
              trigger={(p) => (
                <button {...p} type="button" className="tb-pill tb-pill--memory" disabled={busy} aria-busy={switching || undefined} aria-label={`Memory type: ${memory.label}`}>
                  {switching ? <span className="ui-spinner" aria-hidden="true" /> : <span className="type-dot" data-mem={memory.id} aria-hidden="true" />}
                  <span className="tb-pill__label">{memory.label}</span>
                  <Icon name="chevronDown" />
                </button>
              )}
            />
            <Menu
              label="Chat settings"
              className="tb-menu"
              align="end"
              items={settingsItems}
              footer={note}
              trigger={(p) => (
                <Tooltip content="Chat settings" side="bottom" className="tb-settings-wrap">
                  <IconButton {...p} className="tb-settings" label="Chat settings" disabled={busy}>
                    <Icon name="settings" size="bar" />
                  </IconButton>
                </Tooltip>
              )}
            />
            {home ? (
              <Menu
                label="More"
                align="end"
                items={[
                  { label: "Search chats and commands", icon: "search", onSelect: onOpenPalette },
                  { label: "Settings", icon: "settings", onSelect: onOpenSettings },
                  { label: "Keyboard shortcuts", icon: "keyboard", onSelect: onOpenShortcuts },
                ]}
                trigger={(p) => (
                  <IconButton {...p} label="More" className="tb-more">
                    <Icon name="more" size="bar" />
                  </IconButton>
                )}
              />
            ) : (
            <>
            <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm tb-export tb-share" aria-label="Share chat" onClick={onShare}>
              <Icon name="share" />
              <span className="tb-export__label">Share</span>
            </button>
            <Menu
              label="Export"
              align="end"
              items={[
                ...EXPORT_FORMATS.map((f) => ({ id: f.id, label: f.label, icon: f.icon, onSelect: () => onExport(f.id) })),
                { type: "separator" },
                { type: "label", label: "What the memory learned" },
                ...MEMORY_EXPORTS.map((f) => ({ id: f.id, label: f.label, icon: f.icon, onSelect: () => onExport(f.id) })),
              ]}
              trigger={(p) => (
                <button {...p} type="button" className="ui-btn ui-btn--ghost ui-btn--sm tb-export" aria-label="Export chat">
                  <Icon name="export" />
                  <span className="tb-export__label">Export</span>
                </button>
              )}
            />
            <span className="tb-memory-wrap">
              <Tooltip content={`${shell.memoryVisible ? "Hide" : "Show"} memory (${mod}.)`} side="bottom" align="end">
                <IconButton
                  className="tb-memory"
                  label={shell.memoryVisible ? "Hide memory" : "Show memory"}
                  aria-pressed={shell.memoryVisible}
                  aria-keyshortcuts="Control+. Meta+."
                  onClick={() => {
                    dismissHint();
                    shell.toggleMemory();
                  }}
                >
                  <Icon name="memory" size="bar" />
                </IconButton>
              </Tooltip>
              {hint && (
                <div className="tb-hint" role="status">
                  <span>Memory lives here.</span>
                  <button type="button" className="ui-tb-hint-x" aria-label="Dismiss hint" onClick={dismissHint}>
                    <Icon name="close" size={14} />
                  </button>
                </div>
              )}
            </span>
            </>
            )}
          </>
        )}
      </span>
    </header>
  );
}
