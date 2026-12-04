import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, streamMessage } from "./api";
import { useAuth } from "./auth.jsx";
import { LogoMark } from "./brand/Logo.jsx";
import { prefersReducedMotion } from "./motion.js";
import Shell from "./shell/Shell.jsx";
import { useShellState } from "./shell/state.js";
import { isMac, useKeyboardShortcut } from "./shell/hooks.js";
import { MessagesSkeleton, Skeleton } from "./shell/Skeleton.jsx";
import { AiAvatar, Avatar, Icon, IconButton, Kbd, Menu, Tooltip } from "./ui";
import { setGenerating } from "./state/generating.js";
import { ThemeToggle, useTheme } from "./theme";
import SettingsDialog from "./settings/SettingsDialog.jsx";
import { MEMORY_TYPES } from "./memoryTypes.js";
import { useToast } from "./toast/ToastProvider.jsx";
import Sidebar from "./sidebar/Sidebar.jsx";
import CommandPalette from "./sidebar/CommandPalette.jsx";
import ShortcutsDialog from "./sidebar/ShortcutsDialog.jsx";

function TokenBar({ audit }) {
  if (!audit) return null;
  const pct = Math.min(100, audit.percentage_used);
  return (
    <div className="tokenbar" title={`${audit.total_used_tokens} / ${audit.total_budget} tokens used`}>
      <div className="tokenbar-track">
        <div className={`tokenbar-fill ${audit.is_warning ? "warn" : ""}`} style={{ "--pct": pct / 100 }} />
      </div>
      <span className="muted small">
        {audit.total_used_tokens} / {audit.total_budget} tokens
      </span>
    </div>
  );
}

function MemoryPanel({ conversationId, refreshKey, memoryType, onMemoryType, memoryBusy, onClose }) {
  const [tab, setTab] = useState("entities");
  const [entities, setEntities] = useState([]);
  const [graph, setGraph] = useState({ nodes: [], links: [] });
  const [summary, setSummary] = useState(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => setLoaded(false), [conversationId]);
  useEffect(() => {
    if (!conversationId) return;
    let live = true;
    Promise.all([
      api.entities(conversationId).then(setEntities).catch(() => setEntities([])),
      api.graph(conversationId).then(setGraph).catch(() => setGraph({ nodes: [], links: [] })),
      api.summary(conversationId).then(setSummary).catch(() => setSummary(null)),
    ]).then(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [conversationId, refreshKey]);

  return (
    <div className="memory">
      <div className="memory-head">
        <strong>Memory</strong>
        <span className="memory-head-actions">
          <span className="chip">{memoryType}</span>
          <IconButton className="mem-close panel-close" label="Close memory" size="sm" onClick={onClose}>
            <Icon name="close" />
          </IconButton>
        </span>
      </div>
      <select
        className="memory-select"
        aria-label="Memory type"
        value={memoryType}
        disabled={memoryBusy}
        onChange={(e) => onMemoryType(e.target.value)}
        title="Change memory type. Past messages are summarised first."
      >
        {MEMORY_TYPES.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
      <div className="tabs small-tabs">
        {["entities", "graph", "summary"].map((x) => (
          <button key={x} className={tab === x ? "active" : ""} onClick={() => setTab(x)}>
            {x === "entities" ? `Entities (${entities.length})` : x === "graph" ? `Graph (${graph.links.length})` : "Summary"}
          </button>
        ))}
      </div>

      {!loaded ? (
        <div className="memory-body" role="status" aria-label="Loading memory">
          <Skeleton h={54} r="var(--r-md)" />
          <Skeleton h={54} r="var(--r-md)" />
          <Skeleton h={54} r="var(--r-md)" />
        </div>
      ) : (
        <div className="memory-body fade-in">
          {tab === "entities" &&
            (entities.length === 0 ? (
              <p className="muted small">No entities yet. Use the Entity memory type and chat about people, projects or tools.</p>
            ) : (
              entities.map((e) => (
                <div className="mem-item" key={e.id}>
                  <div>
                    <strong>{e.name}</strong> <span className="chip">{e.entity_type}</span>
                    {e.history?.length > 1 && <span className="chip">v{e.history.length}</span>}
                  </div>
                  <div className="muted small">{e.description}</div>
                </div>
              ))
            ))}

          {tab === "graph" &&
            (graph.links.length === 0 ? (
              <p className="muted small">No relationships yet. Use the Knowledge graph memory type.</p>
            ) : (
              graph.links.map((l, i) => (
                <div className="mem-item triple" key={i}>
                  <span>{l.source}</span>
                  <span className="rel">{l.label}</span>
                  <span>{l.target}</span>
                </div>
              ))
            ))}

          {tab === "summary" && (
            <>
              {summary?.pre_switch_summary && (
                <div className="mem-item">
                  <strong>Before switching memory</strong>
                  <div className="muted small">{summary.pre_switch_summary}</div>
                </div>
              )}
              {summary?.running_summary ? (
                <div className="mem-item">
                  <strong>Running summary</strong>
                  <div className="muted small">{summary.running_summary}</div>
                </div>
              ) : (
                !summary?.pre_switch_summary && (
                  <p className="muted small">No summary yet. It appears after a few messages with Summary memory.</p>
                )
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function Chat() {
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const { cycle: cycleTheme } = useTheme();

  const [personas, setPersonas] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [showArchived, setShowArchived] = useState(false);
  const [activeId, setActiveId] = useState(null);
  const [active, setActive] = useState(null);
  const [messages, setMessages] = useState([]);

  const [newPersona, setNewPersona] = useState("general_assistant");
  const [newMemory, setNewMemory] = useState("buffer");

  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [audit, setAudit] = useState(null);
  const [error, setError] = useState("");
  const [memoryKey, setMemoryKey] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [removing, setRemoving] = useState([]); // [{ id, view }] rows collapsed while their Undo toast is showing
  const [loadingList, setLoadingList] = useState(true);
  const [phase, setPhase] = useState("idle"); // message pane: idle | out | loading | in

  const shell = useShellState({ hasMemory: !!active });
  const bottomRef = useRef(null);
  const messagesRef = useRef(null);
  const scrollPos = useRef(new Map()); // chat id -> scrollTop
  const restoreFor = useRef(null); // chat id whose scroll position to restore after the next render
  const switchSeq = useRef(0);
  const pendingDeletes = useRef(new Map()); // chat id -> function that really deletes it
  const showArchivedRef = useRef(false);
  showArchivedRef.current = showArchived;

  // The sidebar logo "breathes" while a reply is being generated
  useEffect(() => {
    setGenerating(streaming);
    return () => setGenerating(false);
  }, [streaming]);

  // Document title: "{chat title} - Conversational AI"
  useEffect(() => {
    document.title = active?.title ? `${active.title} - Conversational AI` : "Conversational AI";
    return () => {
      document.title = "Conversational AI";
    };
  }, [active?.title]);
  const abortRef = useRef(null);

  const persona = personas.find((p) => p.id === active?.persona_id);

  const loadConversations = useCallback(async () => {
    const view = showArchivedRef.current;
    try {
      const list = await api.conversations(view);
      if (view === showArchivedRef.current) setConversations(list); // an answer for the other view arrived late: drop it
    } catch (e) {
      setError(e.message);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    api.personas().then(setPersonas).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    loadConversations();
  }, [loadConversations, showArchived]);

  // Follow new messages / streamed text, but not when a chat was just (re)opened: that restores its own scroll position.
  useLayoutEffect(() => {
    const id = restoreFor.current;
    if (id && messagesRef.current) {
      restoreFor.current = null;
      const saved = scrollPos.current.get(id);
      messagesRef.current.scrollTop = saved ?? messagesRef.current.scrollHeight;
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamText]);

  const selectConversation = async (id) => {
    shell.setDrawerOpen(false);
    if (id === activeId && active) return;
    abortRef.current?.abort();
    const seq = ++switchSeq.current;
    const hadChat = !!active;
    if (activeId && messagesRef.current) scrollPos.current.set(activeId, messagesRef.current.scrollTop);
    setActiveId(id);
    setError("");
    setStreamText("");
    setStreaming(false);

    let ready = false;
    const fast = prefersReducedMotion();
    if (hadChat) setPhase("out"); // 120ms fade out while the data loads
    else setPhase("loading");
    const faded = hadChat ? new Promise((r) => setTimeout(r, fast ? 0 : 120)) : Promise.resolve();
    faded.then(() => seq === switchSeq.current && !ready && setPhase("loading"));
    try {
      const [detail, tokens] = await Promise.all([api.getConversation(id), api.tokens(id), faded].map((p) => p));
      ready = true;
      if (seq !== switchSeq.current) return; // a newer click won
      restoreFor.current = id;
      setActive(detail);
      setMessages(detail.messages);
      setAudit(tokens);
      setPhase("in");
    } catch (e) {
      ready = true;
      if (seq !== switchSeq.current) return;
      setError(e.message);
      setPhase("idle");
    }
  };

  const newChat = async () => {
    setError("");
    try {
      const conv = await api.createConversation({ persona_id: newPersona, memory_type: newMemory });
      await loadConversations();
      await selectConversation(conv.id);
      requestAnimationFrame(() => document.getElementById("message-input")?.focus({ preventScroll: true }));
    } catch (e) {
      setError(e.message);
    }
  };

  const onPersonaPick = (id) => {
    setNewPersona(id);
    const p = personas.find((x) => x.id === id);
    if (p?.default_memory) setNewMemory(p.default_memory);
  };

  const send = async (e) => {
    e?.preventDefault();
    const content = input.trim();
    if (!content || streaming || !activeId) return;

    setError("");
    setInput("");
    setStreaming(true);
    setStreamText("");
    setMessages((m) => [...m, { id: `tmp-${Date.now()}`, role: "user", content }]);

    const controller = new AbortController();
    abortRef.current = controller;
    let failed = false;

    try {
      await streamMessage(
        activeId,
        content,
        {
          onMeta: (meta) => setAudit(meta.token_audit),
          onToken: (t) => setStreamText((s) => s + t),
          onError: (msg) => {
            failed = true;
            setError(`The AI could not answer: ${msg}`);
          },
        },
        controller.signal
      );
    } catch (err) {
      if (err.name !== "AbortError") {
        failed = true;
        setError(err.message);
      }
    }

    setStreaming(false);
    setStreamText("");
    setMemoryKey((k) => k + 1);

    // Reload saved messages from the server (also drops the optimistic one if the turn failed)
    try {
      const detail = await api.getConversation(activeId);
      setMessages(detail.messages);
      setActive(detail);
      if (failed) setInput(content);
      else if (detail.title === "New Conversation" && detail.messages.length >= 2) {
        const title = content.length > 40 ? `${content.slice(0, 40)}…` : content;
        await api.updateConversation(activeId, { title });
        setActive((a) => ({ ...a, title }));
        loadConversations();
      }
      setAudit(await api.tokens(activeId));
    } catch {
      /* non-fatal */
    }
    setMemoryKey((k) => k + 1);
    loadConversations();
  };

  const switchMemory = async (type) => {
    setSwitching(true);
    setError("");
    try {
      const updated = await api.updateConversation(activeId, { memory_type: type });
      setActive((a) => ({ ...a, ...updated }));
      setMemoryKey((k) => k + 1);
      loadConversations();
    } catch (e) {
      setError(e.message);
    } finally {
      setSwitching(false);
    }
  };

  const closeChat = () => {
    abortRef.current?.abort();
    setActiveId(null);
    setActive(null);
    setMessages([]);
    setStreaming(false);
    setStreamText("");
  };

  const renameChat = async (id, title) => {
    const t = title.trim();
    if (!t) return;
    if (t === conversations.find((c) => c.id === id)?.title) return;
    setConversations((cs) => cs.map((c) => (c.id === id ? { ...c, title: t } : c)));
    if (id === activeId) setActive((a) => ({ ...a, title: t }));
    try {
      await api.updateConversation(id, { title: t });
    } catch (e) {
      setError(e.message);
      loadConversations();
    }
  };

  // Pin: wait for the server, then reload once, so the row moves a single time (the server also bumps updated_at)
  const togglePin = async (id) => {
    try {
      await api.togglePin(id);
      await loadConversations();
    } catch (e) {
      setError(e.message);
    }
  };

  const isRemoving = (id) => removing.some((r) => r.id === id && r.view === showArchived);
  const addRemoving = (id) => setRemoving((r) => [...r.filter((x) => x.id !== id), { id, view: showArchivedRef.current }]);
  const dropRemoving = (id) => setRemoving((r) => r.filter((x) => x.id !== id));

  // Archive / Unarchive: the row collapses and a toast offers Undo for 5s.
  const archiveChat = async (id) => {
    const wasArchived = showArchivedRef.current;
    addRemoving(id);
    if (id === activeId) closeChat();
    try {
      await api.toggleArchive(id);
    } catch (e) {
      dropRemoving(id);
      setError(e.message);
      return;
    }
    toast({
      message: wasArchived ? "Chat unarchived" : "Chat archived",
      action: {
        label: "Undo",
        onClick: async () => {
          dropRemoving(id);
          try {
            await api.toggleArchive(id);
          } catch (e) {
            setError(e.message);
          }
          loadConversations();
        },
      },
      onClose: async (reason) => {
        if (reason === "action") return;
        await loadConversations();
        dropRemoving(id);
      },
    });
  };

  // Delete: no confirm dialog. The row collapses, a toast offers Undo for 5s, and the real request only fires after it.
  const deleteChat = (id) => {
    addRemoving(id);
    if (id === activeId) closeChat();
    const commit = async () => {
      pendingDeletes.current.delete(id);
      try {
        await api.deleteConversation(id);
        await loadConversations();
      } catch (e) {
        setError(e.message);
      }
      dropRemoving(id);
    };
    pendingDeletes.current.set(id, commit);
    toast({
      message: "Chat deleted",
      action: {
        label: "Undo",
        onClick: () => {
          pendingDeletes.current.delete(id);
          dropRemoving(id);
        },
      },
      onClose: (reason) => {
        if (reason !== "action") pendingDeletes.current.get(id)?.();
      },
    });
  };

  // Anything still waiting on an Undo toast is final once the user leaves
  const flushPending = () => Promise.all([...pendingDeletes.current.values()].map((fn) => fn()));
  const logoutNow = async () => {
    await flushPending();
    logout();
  };

  const exportChat = async (id = activeId, title = active?.title) => {
    try {
      const data = await api.exportConversation(id);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(title || "conversation").replace(/[^\w-]+/g, "_")}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message);
    }
  };

  const setPersona = async (id) => {
    if (!active) return onPersonaPick(id);
    try {
      await api.updateConversation(activeId, { persona_id: id });
      setActive((a) => ({ ...a, persona_id: id }));
      loadConversations();
    } catch (e) {
      setError(e.message);
    }
  };
  const setMemory = (type) => {
    if (!active) return setNewMemory(type);
    if (!switching && !streaming && type !== active.memory_type) switchMemory(type);
  };

  // Command palette: chat search goes through the backend (it matches titles only), archived chats included
  const searchChats = useCallback(async (q) => {
    const [live, archived] = await Promise.all([api.conversations(false, q), api.conversations(true, q)]);
    return [...live, ...archived].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  }, []);
  const openPalette = () => {
    shell.closeOverlays();
    setPaletteOpen(true);
  };

  const onKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) send(e);
  };

  // pane "in" -> idle once its animation is done
  useEffect(() => {
    if (phase !== "in") return;
    const id = setTimeout(() => setPhase("idle"), 260);
    return () => clearTimeout(id);
  }, [phase]);

  const hasChat = !!activeId;
  const mod = isMac() ? "⌘" : "Ctrl+";
  const keys = { newChat: isMac() ? "⇧⌘O" : "Ctrl+Shift+O", search: `${mod}K` };

  useKeyboardShortcut("k", () => {
    shell.closeOverlays();
    setPaletteOpen((o) => !o);
  });
  useKeyboardShortcut("o", () => newChat(), { shift: true });

  const sidebar = (
    <Sidebar
      user={user}
      shell={shell}
      keys={keys}
      personas={personas}
      newPersona={newPersona}
      newMemory={newMemory}
      onNewPersona={onPersonaPick}
      onNewMemory={setNewMemory}
      onNewChat={newChat}
      onOpenPalette={openPalette}
      showArchived={showArchived}
      onViewChange={setShowArchived}
      onOpenSettings={() => setSettingsOpen(true)}
      onOpenShortcuts={() => setShortcutsOpen(true)}
      onLogout={logoutNow}
      list={{
        conversations: loadingList ? [] : conversations,
        loading: loadingList,
        activeId,
        streamingId: streaming ? activeId : null,
        collapsedIds: new Set(removing.filter((r) => r.view === showArchived).map((r) => r.id)),
        onSelect: selectConversation,
        onPin: togglePin,
        onArchive: archiveChat,
        onDelete: deleteChat,
        onRename: renameChat,
        onExport: exportChat,
      }}
    />
  );

  const rail = (
    <>
      <span className="rail__mark"><LogoMark live size={24} /></span>
      <IconButton label="New chat" title={`New chat (${keys.newChat})`} onClick={newChat}>
        <Icon name="plus" size="bar" />
      </IconButton>
      <IconButton label="Search chats and commands" title={`Search (${keys.search})`} onClick={openPalette}>
        <Icon name="search" size="bar" />
      </IconButton>
      <span className="rail__spacer" />
      <button className="rail__avatar" aria-label="Expand sidebar" title={user.name || user.email} onClick={() => shell.setSidebarCollapsed(false)}>
        <Avatar src={user.avatar_url} name={user.name || user.email} size="md" />
      </button>
    </>
  );

  const memory = active ? (
    <MemoryPanel
      conversationId={activeId}
      refreshKey={memoryKey}
      memoryType={active.memory_type}
      onMemoryType={switchMemory}
      memoryBusy={switching || streaming}
      onClose={() => shell.setSheetOpen(false)}
    />
  ) : null;

  return (
    <>
      <Shell shell={shell} sidebar={sidebar} rail={rail} memory={memory}>
        <header className="topbar">
          <Tooltip content={<>Toggle sidebar <Kbd>{mod}B</Kbd></>} side="bottom" align="start">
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
          {hasChat ? (
            active ? (
              <>
                <input
                  className="title-input"
                  aria-label="Chat title"
                  key={`${active.id}-${active.title}`}
                  defaultValue={active.title}
                  onBlur={(e) => renameChat(activeId, e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
                />
                <Menu
                  label="Persona of this chat"
                  align="start"
                  items={personas.map((p) => ({
                    id: p.id,
                    label: p.name,
                    icon: <AiAvatar name={p.name} size={18} />,
                    checked: p.id === active.persona_id,
                    onSelect: () => setPersona(p.id),
                  }))}
                  trigger={(p) => (
                    <button {...p} type="button" className="ui-btn ui-btn--ghost ui-btn--sm topbar-persona" disabled={streaming} aria-label={`Persona of this chat: ${persona?.name || "Assistant"}`}>
                      <AiAvatar name={persona?.name} size={18} />
                      <span>{persona?.name}</span>
                      <Icon name="chevronDown" />
                    </button>
                  )}
                />
              </>
            ) : (
              <span className="topbar-title"><Skeleton w="40%" h={16} /></span>
            )
          ) : (
            <span className="topbar-title">Select or start a chat</span>
          )}
          <span className="topbar-actions">
            {active && (
              <>
                <select
                  className="topbar-select"
                  aria-label="Memory type of this chat"
                  value={active.memory_type}
                  disabled={switching || streaming}
                  onChange={(e) => switchMemory(e.target.value)}
                  title="Change memory type. Past messages are summarised first."
                >
                  {MEMORY_TYPES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <button className="btn-icon-label" onClick={() => exportChat()} aria-label="Export chat">
                  <Icon name="export" />
                  <span className="btn-label">Export</span>
                </button>
                <Tooltip content={<>Toggle memory <Kbd>{mod}.</Kbd></>} side="bottom" align="end">
                  <button
                    className="btn-icon-label"
                    onClick={shell.toggleMemory}
                    aria-pressed={shell.memoryVisible}
                    aria-keyshortcuts="Control+. Meta+."
                    aria-label={shell.memoryVisible ? "Hide memory" : "Show memory"}
                  >
                    <Icon name="memory" />
                    <span className="btn-label">{shell.memoryVisible ? "Hide memory" : "Show memory"}</span>
                  </button>
                </Tooltip>
              </>
            )}
            <ThemeToggle side="bottom" align="end" />
          </span>
        </header>

        {error && (
          <div className="error banner">
            <span>{error}</span>
            <IconButton label="Dismiss error" size="sm" onClick={() => setError("")}>
              <Icon name="close" />
            </IconButton>
          </div>
        )}

        {!hasChat ? (
          <div className="empty fade-in">
            <h2>Welcome, {user.name?.split(" ")[0] || "there"}</h2>
            <p className="muted">Press “New chat” to begin. The arrow beside it sets the persona and memory type, and {keys.search} searches your chats.</p>
            <div className="mem-cards">
              {MEMORY_TYPES.map((m) => (
                <div className="mem-card" key={m.id}>
                  <strong>{m.label}</strong>
                  <span className="muted small">{m.hint}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="content">
            <section className="chat">
              <div className="pane" data-phase={phase}>
                <div className="messages" ref={messagesRef}>
                  {!active || phase === "loading" ? (
                    <MessagesSkeleton />
                  ) : (
                    <>
                      {messages.length === 0 && !streaming && <p className="muted center pad">Say hello to start the conversation.</p>}
                      {messages.map((m) => (
                        <div key={m.id} className={`msg ${m.role}`}>
                          <div className="who">
                            {m.role === "user" ? (
                              "You"
                            ) : (
                              <>
                                <AiAvatar name={persona?.name} size={18} />
                                {persona?.name || "Assistant"}
                              </>
                            )}
                          </div>
                          <div className="bubble">{m.content}</div>
                        </div>
                      ))}
                      {streaming && (
                        <div className="msg assistant">
                          <div className="who">
                            <AiAvatar name={persona?.name} size={18} />
                            {persona?.name || "Assistant"}
                          </div>
                          <div className="bubble">{streamText || <span className="typing">Thinking…</span>}</div>
                        </div>
                      )}
                    </>
                  )}
                  <div ref={bottomRef} />
                </div>
              </div>

              <div className="composer">
                <TokenBar audit={audit} />
                <form onSubmit={send}>
                  <textarea
                    id="message-input"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={onKeyDown}
                    placeholder="Type a message… (Enter to send, Shift+Enter for new line)"
                    aria-label="Message"
                    rows={2}
                    disabled={streaming || !active}
                  />
                  <button className="primary btn-icon-label" disabled={streaming || !input.trim() || !active}>
                    <Icon name="send" />
                    {streaming ? "…" : "Send"}
                  </button>
                </form>
              </div>
            </section>
          </div>
        )}
      </Shell>
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} mod={mod} keys={keys} />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        recent={conversations.filter((c) => !c.is_archived)}
        searchChats={searchChats}
        onOpenChat={selectConversation}
        actions={[
          { id: "new", label: "New chat", icon: "plus", shortcut: keys.newChat, run: newChat },
          { id: "theme", label: "Toggle theme", icon: "sun", run: () => cycleTheme() },
          { id: "settings", label: "Open settings", icon: "settings", run: () => setSettingsOpen(true) },
          ...(active ? [{ id: "export", label: "Export chat", icon: "export", run: () => exportChat() }] : []),
          ...(active ? [{ id: "memory", label: "Toggle memory panel", icon: "memory", shortcut: `${mod}.`, run: shell.toggleMemory }] : []),
          { id: "logout", label: "Log out", icon: "logout", run: logoutNow },
        ]}
        personas={personas}
        currentPersonaId={active ? active.persona_id : newPersona}
        onPersona={setPersona}
        memoryTypes={MEMORY_TYPES}
        currentMemory={active ? active.memory_type : newMemory}
        onMemory={setMemory}
        scope={active ? "this chat" : "new chats"}
      />
    </>
  );
}
