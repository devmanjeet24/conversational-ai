import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import "./chatStyles.js";
import { api, streamMessage } from "./api";
import { applyStage, applyTool } from "./pipeline/steps.js";
import { useAuth } from "./auth.jsx";
import { LogoMark } from "./brand/Logo.jsx";
import { prefersReducedMotion } from "./motion.js";
import Shell from "./shell/Shell.jsx";
import { useShellState } from "./shell/state.js";
import { isMac, useKeyboardShortcut } from "./shell/hooks.js";
import { MessagesSkeleton, Skeleton } from "./shell/Skeleton.jsx";
import { useSkeleton } from "./hooks.js";
import { Avatar, Icon, IconButton, Menu } from "./ui";
import { setGenerating } from "./state/generating.js";
import { useTheme } from "./theme";
const SettingsPage = lazy(() => import("./settings/SettingsPage.jsx"));
import { usePrefs } from "./prefs.js";
import { MEMORY_NOTE, MEMORY_TYPES, memoryItems, resolveMemory } from "./memoryTypes.js";
import { useToast } from "./toast/ToastProvider.jsx";
import Sidebar from "./sidebar/Sidebar.jsx";
import MessageList from "./messages/MessageList.jsx";
import Composer from "./composer/Composer.jsx";
import Welcome from "./welcome/Welcome.jsx";
import { readDraft, writeDraft } from "./composer/helpers.js";
import { useAttachments } from "./composer/useAttachments.js";
import ShareDialog from "./topbar/ShareDialog.jsx";
import { parseRoute, pathFor } from "./route.js";
const CommandPalette = lazy(() => import("./sidebar/CommandPalette.jsx"));
const ShortcutsDialog = lazy(() => import("./sidebar/ShortcutsDialog.jsx"));
const KnowledgeDialog = lazy(() => import("./knowledge/KnowledgeDialog.jsx"));
import TopBar from "./topbar/TopBar.jsx";
import MemoryPanel from "./memory/MemoryPanel.jsx";
import { EXPORT_FORMATS, MEMORY_EXPORTS, download, fileName, render, renderMemory } from "./topbar/exportChat.js";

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

  const prefs = usePrefs();
  const [newPersona, setNewPersona] = useState(prefs.defaultPersona);
  const [newMemory, setNewMemory] = useState(resolveMemory(prefs.defaultMemory, null));
  // Changing a default in Settings changes what the next new chat starts with
  useEffect(() => setNewPersona(prefs.defaultPersona), [prefs.defaultPersona]);
  // A persona that was deleted cannot stay picked for the next chat
  useEffect(() => {
    if (personas.length && !personas.some((p) => p.id === newPersona)) setNewPersona("general_assistant");
  }, [personas, newPersona]);
  // "auto" follows the default persona's recommendation (and waits for the persona list to arrive)
  useEffect(() => setNewMemory(resolveMemory(prefs.defaultMemory, personas.find((p) => p.id === prefs.defaultPersona))), [prefs.defaultMemory, prefs.defaultPersona, personas]);

  const [input, setInput] = useState(() => readDraft(null));
  const [starting, setStarting] = useState(false); // the first message from the welcome screen is creating its chat
  const [sentOnce, setSentOnce] = useState(() => {
    try { return sessionStorage.getItem("cai_sent") === "1"; } catch { return false; }
  }); // the keyboard hints fade away after the first successful send of the session
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [pipe, setPipe] = useState(null); // { cid, stages }: the steps of the newest reply, for the "how I answered" strip
  const [settling, setSettling] = useState(false); // the reply is complete; waiting for the saved copy so nothing flickers
  const [streamMarks, setStreamMarks] = useState([]); // source offsets of the newest text chunks (they fade in)
  const [turnError, setTurnError] = useState(null); // { content, message }: the last send failed, shown inline with Retry
  const [audit, setAudit] = useState(null);
  const [error, setError] = useState("");
  // Request failures show as an error toast (stays until dismissed); the text then clears so the same failure can show again
  useEffect(() => {
    if (!error) return;
    toast.error("Request failed", { description: error });
    setError("");
  }, [error, toast]);
  const [memoryKey, setMemoryKey] = useState(0);
  const [learned, setLearned] = useState({}); // user message id -> what the memory picked up from it
  const [switching, setSwitching] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Rarely used layers load on first open, then stay mounted so they can animate out
  const seen = useRef({});
  if (settingsOpen) seen.current.settings = true;
  if (shortcutsOpen) seen.current.shortcuts = true;
  if (knowledgeOpen) seen.current.knowledge = true;
  if (paletteOpen) seen.current.palette = true;
  const [removing, setRemoving] = useState([]); // [{ id, view }] rows collapsed while their Undo toast is showing
  const [loadingList, setLoadingList] = useState(true);
  const [phase, setPhase] = useState("idle"); // message pane: idle | out | loading | in

  const shell = useShellState({ hasMemory: !!active });
  const listRef = useRef(null);
  const messagesRef = useRef(null);
  const [scrolled, setScrolled] = useState(false); // the top bar hairline shows once the list scrolled past 8px
  const scrollRaf = useRef(0);
  const onMessagesScroll = (e) => {
    const el = e.currentTarget;
    cancelAnimationFrame(scrollRaf.current);
    scrollRaf.current = requestAnimationFrame(() => setScrolled(el.scrollTop > 8));
  };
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
  const att = useAttachments(); // files picked for the next message
  const [sharing, setSharing] = useState(false); // the Share dialog is open

  // Drafts live per chat ("new" = the welcome screen); typing saves, sending clears, opening a chat loads its draft
  const draftKey = activeId || null;
  const updateInput = (text) => {
    setInput(text);
    writeDraft(draftKey, text);
  };
  useEffect(() => {
    setInput(readDraft(activeId || null));
    att.clear(); // picked files belong to the chat they were picked in
  }, [activeId]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // A chat that was just (re)opened gets its own scroll position back; the list follows new text by itself.
  useLayoutEffect(() => {
    const id = restoreFor.current;
    if (id && messagesRef.current) {
      restoreFor.current = null;
      const saved = scrollPos.current.get(id);
      messagesRef.current.scrollTop = saved ?? messagesRef.current.scrollHeight;
      listRef.current?.sync();
    }
  }, [messages]);

  const selectConversation = async (id) => {
    shell.setDrawerOpen(false);
    if (id === activeId && active) return;
    abortRef.current?.abort();
    const seq = ++switchSeq.current;
    const hadChat = !!active;
    if (activeId && messagesRef.current) scrollPos.current.set(activeId, messagesRef.current.scrollTop);
    setActiveId(id);
    setScrolled(false);
    setError("");
    setStreamText("");
    setPipe(null);
    setStreaming(false);
    setSettling(false);
    setTurnError(null);

    let ready = false;
    const fast = prefersReducedMotion();
    if (hadChat) setPhase("out"); // 120ms fade out while the data loads
    else setPhase("loading");
    const faded = hadChat ? new Promise((r) => setTimeout(r, fast ? 0 : 120)) : Promise.resolve();
    const loadingSince = { t: hadChat ? 0 : Date.now() }; // when the skeleton phase began (it shows 150ms later)
    faded.then(() => {
      if (seq !== switchSeq.current || ready) return;
      loadingSince.t = Date.now();
      setPhase("loading");
    });
    try {
      const [detail, tokens] = await Promise.all([api.getConversation(id), api.tokens(id), faded].map((p) => p));
      ready = true;
      if (seq !== switchSeq.current) return; // a newer click won
      // A skeleton that did appear (after 150ms) stays at least 300ms, so it never flickers
      const shown = loadingSince.t ? Date.now() - loadingSince.t - 150 : -1;
      if (shown > 0 && shown < 300) {
        await new Promise((r) => setTimeout(r, 300 - shown));
        if (seq !== switchSeq.current) return;
      }
      restoreFor.current = id;
      setActive(detail);
      setMessages(detail.messages);
      setAudit(tokens);
      setPhase("in");
    } catch (e) {
      ready = true;
      if (seq !== switchSeq.current) return;
      if (e.status === 404) {
        // An old or mistyped link, or a chat that was deleted: go back to the welcome screen and say so
        closeChat();
        toast.error("Chat not found", { description: "That link may be old, or the chat was deleted." });
        setPhase("idle");
        return;
      }
      setError(e.message);
      setPhase("idle");
    }
  };

  // "New chat": a chat that has no message yet is already a new chat, so it is reused and only a chat with something in it
  // gets a new one. Without this, pressing the button (or Ctrl+Shift+O) again and again filled the list with empty "New Conversation" rows.
  const creatingChat = useRef(false);
  const newChat = async () => {
    if (creatingChat.current) return; // a second click while the first chat is still being made
    setError("");
    const focusInput = () => requestAnimationFrame(() => document.getElementById("message-input")?.focus({ preventScroll: true }));

    // The welcome screen has no chat yet: the first message creates it (see send). Nothing to create here.
    if (!activeId) {
      setSettingsOpen(false);
      focusInput();
      return;
    }

    // An open chat with no messages and nothing happening in it: reuse it, but give it the persona and memory picked for new chats
    const emptyAndIdle = !!active && messages.length === 0 && !streaming && !starting && !turnError && phase !== "loading";
    if (emptyAndIdle) {
      creatingChat.current = true;
      try {
        const patch = {};
        if (newPersona && newPersona !== active.persona_id) patch.persona_id = newPersona;
        if (newMemory && newMemory !== active.memory_type) patch.memory_type = newMemory;
        if (Object.keys(patch).length) {
          const updated = await api.updateConversation(activeId, patch);
          setActive((a) => (a && a.id === updated.id ? { ...a, ...updated } : a));
          setMemoryKey((k) => k + 1);
          loadConversations();
        }
        setSettingsOpen(false);
        focusInput();
      } catch (e) {
        setError(e.message);
      } finally {
        creatingChat.current = false;
      }
      return;
    }

    creatingChat.current = true;
    try {
      const conv = await api.createConversation({ persona_id: newPersona, memory_type: newMemory });
      await loadConversations();
      await selectConversation(conv.id);
      focusInput();
    } catch (e) {
      setError(e.message);
    } finally {
      creatingChat.current = false;
    }
  };

  const onPersonaPick = (id) => {
    setNewPersona(id);
    const p = personas.find((x) => x.id === id);
    if (p?.default_memory) setNewMemory(p.default_memory);
  };

  // cid: the chat to send to (the welcome screen creates it first, so the state is not updated yet)
  // opts.rewindFrom: id of a saved message to replace: it and everything after it are deleted first (edit / regenerate)
  const sendContent = async (content, cid = activeId, opts = {}) => {
    if (!content || streaming || !cid) return;

    const seq = switchSeq.current;
    const mine = () => seq === switchSeq.current; // false once the user opened another chat meanwhile
    setError("");
    setTurnError(null);
    setStreaming(true);
    setSettling(false);
    setStreamText("");
    setStreamMarks([]);
    setPipe({ cid, stages: {} });
    let files = opts.attachments || []; // [{ id, filename, kind, size_bytes, preview? }] travelling with this message
    if (opts.rewindFrom) {
      try {
        const res = await api.rewindFrom(cid, opts.rewindFrom);
        // The replaced question's files come back waiting: send them again with the new question
        const had = messages.find((m) => m.id === opts.rewindFrom)?.attachments || [];
        files = had.filter((a) => (res?.attachment_ids || []).includes(a.id));
      } catch (e) {
        if (mine()) {
          setStreaming(false);
          setError(e.status === 404 ? "That message is already gone. Reload the chat and try again." : e.message);
        }
        return;
      }
      if (!mine()) return;
      setMessages((ms) => {
        const i = ms.findIndex((m) => m.id === opts.rewindFrom);
        return i < 0 ? ms : ms.slice(0, i);
      });
    }
    setMessages((m) => [...m, { id: `tmp-${Date.now()}`, role: "user", content, attachments: files }]);
    listRef.current?.scrollToBottom("smooth"); // sending is a request to see the answer

    const controller = new AbortController();
    abortRef.current = controller;
    let failed = null;
    let stopped = false;
    let cut = false; // the stream ended without "done" or "error"

    // Tokens are collected and shown once per animation frame; each batch remembers where it starts (those chunks fade in)
    let pending = "";
    let shown = "";
    let marks = [];
    let raf = 0;
    const flush = () => {
      raf = 0;
      if (!pending || !mine()) return;
      marks = [...marks.filter((m) => performance.now() - m.t < 400), { o: shown.length, t: performance.now() }].slice(-24);
      shown += pending;
      pending = "";
      setStreamText(shown);
      setStreamMarks(marks.map((m) => m.o));
    };

    try {
      await streamMessage(
        cid,
        content,
        {
          onMeta: (meta) => mine() && setAudit(meta.token_audit),
          onStage: (ev) => mine() && setPipe((p) => (p && p.cid === cid ? { ...p, stages: applyStage(p.stages, ev) } : p)),
          onTool: (ev) => mine() && setPipe((p) => (p && p.cid === cid ? { ...p, tool: applyTool(ev) } : p)),
          onToken: (tok) => {
            pending += tok;
            if (!raf) raf = requestAnimationFrame(flush);
          },
          onError: (msg) => {
            failed = `The AI could not answer: ${msg}`;
          },
        },
        controller.signal,
        files.map((f) => f.id)
      );
    } catch (err) {
      if (err.name === "AbortError") stopped = true;
      else {
        failed = err.message;
        cut = !!err.cut;
      }
    }
    cancelAnimationFrame(raf);
    if (!mine()) {
      loadConversations(); // another chat is open now: leave its screen alone
      return;
    }
    flush();
    setStreamMarks([]);
    if (failed || stopped) setPipe(null); // the steps of a reply that did not arrive would only mislead

    if (failed) {
      setTurnError({ content, message: failed, attachments: files });
    } else {
      setSettling(true); // the finished text stays on screen until the saved copy replaces it
      setSentOnce(true);
      try { sessionStorage.setItem("cai_sent", "1"); } catch { /* storage blocked */ }
    }
    if (stopped && !shown) setInput((cur) => (cur ? cur : content)); // stopped before the first word: nothing was kept, give the text back
    setMemoryKey((k) => k + 1);

    // Reload the saved messages (this also drops the optimistic one if the turn failed).
    // After Stop the server saves the partial reply a moment later, so wait for it.
    const savedPartial = (d) => {
      const n = d.messages.length;
      return n >= 2 && d.messages[n - 2].content === content && d.messages[n - 1].role === "assistant" && d.messages[n - 1].content.startsWith(shown.slice(0, 24));
    };
    try {
      let detail = await api.getConversation(cid);
      for (let i = 0; (stopped || cut) && shown && !savedPartial(detail) && i < 10; i++) {
        await new Promise((r) => setTimeout(r, 300));
        detail = await api.getConversation(cid);
      }
      if (!mine()) return;
      if (cut && shown && savedPartial(detail)) setTurnError(null); // the connection broke, but the server has the turn: no Retry, it would ask twice
      const keepLocal = stopped && shown && !savedPartial(detail); // the server did not keep it: show it anyway until the next reload
      setMessages(keepLocal ? [...detail.messages, { id: "local-u", role: "user", content }, { id: "local-a", role: "assistant", content: shown }] : detail.messages);
      setActive(detail);
      if (!failed && detail.title === "New Conversation" && detail.messages.length >= 2) {
        const title = content.length > 40 ? `${content.slice(0, 40)}…` : content;
        await api.updateConversation(cid, { title });
        if (mine()) setActive((a) => ({ ...a, title }));
        loadConversations();
      }
      const tokens = await api.tokens(cid);
      if (mine()) setAudit(tokens);
    } catch {
      /* non-fatal */
    }
    if (!mine()) return;
    setStreaming(false);
    setSettling(false);
    setStreamText("");
    setMemoryKey((k) => k + 1);
    loadConversations();
    warnAboutLimit();
  };

  // Tell the user once per level (80% used, all used) per browser session how close they are to the daily message limit
  const warnAboutLimit = async () => {
    try {
      const { limit } = await api.usage();
      if (!limit.limit) return;
      const level = limit.reached ? "reached" : limit.used / limit.limit >= 0.8 ? "near" : null;
      if (!level || sessionStorage.getItem("cai_limit_warned") === level) return;
      sessionStorage.setItem("cai_limit_warned", level);
      toast.info(level === "reached" ? "Daily message limit reached" : "Close to the daily message limit", {
        description: level === "reached" ? `You have used all ${limit.limit} messages for the last 24 hours. See Settings, Usage.` : `${limit.used} of ${limit.limit} messages used in the last 24 hours.`,
      });
    } catch {
      /* the notice is an extra */
    }
  };

  // What the memory learned, per user message: loaded when a chat opens and again after every turn
  useEffect(() => {
    setLearned({});
    if (!activeId) return undefined;
    let on = true;
    api
      .learned(activeId)
      .then((items) => {
        if (!on) return;
        const by = {};
        for (const it of items) (by[it.message_id] ||= []).push(it);
        setLearned(by);
      })
      .catch(() => {}); // the chips are an extra: a failure just shows none
    return () => {
      on = false;
    };
  }, [activeId, memoryKey]);

  // Take one remembered item back. It disappears at once; if the server refuses, it comes back with the reason.
  const forget = async (item) => {
    if (!activeId) return;
    const drop = (list) => list.filter((x) => !(x.kind === item.kind && x.id === item.id));
    setLearned((l) => ({ ...l, [item.message_id]: drop(l[item.message_id] || []) }));
    try {
      await (item.kind === "fact" ? api.forgetFact(activeId, item.id) : api.forgetEntity(activeId, item.id));
      toast.success("Forgotten", { description: item.text });
    } catch (e) {
      toast.error("Could not forget it", { description: e.message });
    }
    setMemoryKey((k) => k + 1); // refreshes the chips and the Memory panel with what the server really has
  };

  const stop = () => abortRef.current?.abort();

  // Send from the composer. On the welcome screen there is no chat yet: create it (current persona + memory type) and send into it.
  const send = async () => {
    const typed = input.trim();
    const files = att.ready.map((f) => ({ id: f.id, filename: f.name, kind: f.kind, size_bytes: f.size, truncated: f.truncated, preview: f.preview }));
    if ((!typed && !files.length) || streaming || starting || att.uploading) return;
    // Files only: the question is "look at this"
    const content = typed || (files.length > 1 ? "Please look at the attached files." : "Please look at the attached file.");
    writeDraft(draftKey, "");
    setInput("");
    if (activeId) {
      att.clear();
      return sendContent(content, activeId, { attachments: files });
    }
    setStarting(true);
    try {
      const conv = await api.createConversation({ persona_id: newPersona, memory_type: newMemory });
      await loadConversations();
      await selectConversation(conv.id);
      setStarting(false);
      att.clear(); // after the chat opened (opening a chat clears the picked files)
      await sendContent(content, conv.id, { attachments: files });
    } catch (e) {
      setStarting(false);
      setError(e.message);
      updateInput(typed);
    }
  };

  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  // A message the server has saved (not the optimistic copy of one that is still being sent or that failed)
  const isSaved = (m) => !!m && typeof m.id === "string" && !/^(tmp|local)-|^failed$|^stream$/.test(m.id);
  // Regenerate replaces the last turn: the question and its reply are deleted, then the question is asked again
  const regenerate = () => lastUser && sendContent(lastUser.content, activeId, isSaved(lastUser) ? { rewindFrom: lastUser.id } : {});
  // Edit a sent message: it and everything after it are replaced by the new text and the reply to it
  const editSaved = (message, text) => sendContent(text, activeId, { rewindFrom: message.id });
  const editMessage = (text) => {
    updateInput(text);
    requestAnimationFrame(() => {
      const el = document.getElementById("message-input");
      el?.focus();
      el?.setSelectionRange(text.length, text.length);
    });
  };

  const switchMemory = async (type) => {
    setSwitching(true);
    setError("");
    try {
      const updated = await api.updateConversation(activeId, { memory_type: type });
      setActive((a) => ({ ...a, ...updated }));
      setMemoryKey((k) => k + 1);
      loadConversations();
      const label = MEMORY_TYPES.find((m) => m.id === type)?.label || type;
      if (updated?.summary_failed) {
        // The switch worked, but the recap of the earlier messages could not be made; the old recap (if any) is kept
        const why = updated.summary_failed_reason === "no_key"
          ? "No Groq key is set, so no recap of the earlier messages could be made."
          : "The helper model did not answer, so no recap of the earlier messages could be made.";
        toast.warning(`Switched to ${label}, but the summary failed`, { description: `${why} Your old summary (if any) is kept.` });
      } else {
        toast.success(`Memory type: ${label}`, { description: "Applies from your next message." });
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setSwitching(false);
    }
  };

  const closeChat = () => {
    replaceNext.current = true; // leaving a chat that is gone (deleted, archived, not found): the address is replaced, not stacked
    abortRef.current?.abort();
    switchSeq.current++;
    setActiveId(null);
    setScrolled(false);
    setActive(null);
    setMessages([]);
    setStreaming(false);
    setSettling(false);
    setTurnError(null);
    setStreamText("");
    setPipe(null);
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
      title: wasArchived ? "Chat unarchived" : "Chat archived",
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
      title: "Chat deleted",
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

  // Empty "New Conversation" chats (nothing in them): one click removes them all
  const clearEmptyChats = async (ids) => {
    try {
      await Promise.all(ids.map((id) => api.deleteConversation(id)));
      await loadConversations();
      toast.success(`Cleared ${ids.length} empty ${ids.length === 1 ? "chat" : "chats"}`);
    } catch (e) {
      setError(e.message);
    }
  };

  // Anything still waiting on an Undo toast is final once the user leaves
  const flushPending = () => Promise.all([...pendingDeletes.current.values()].map((fn) => fn()));
  const logoutNow = async () => {
    await flushPending();
    logout();
  };

  const exportChat = async (id = activeId, title = active?.title, format = "json") => {
    try {
      const m = MEMORY_EXPORTS.find((x) => x.id === format);
      if (m) {
        const text = renderMemory(await api.exportMemory(id), m.id);
        if (text === null) return toast.info("Nothing to export yet", { description: "This chat's memory has no " + (m.id === "mem-entities" ? "entities" : m.id === "mem-facts" ? "facts" : "memory") + " so far." });
        const name = fileName(title, m.ext);
        download(name, text, m.mime);
        return toast.success(`Exported ${name}`);
      }
      const f = EXPORT_FORMATS.find((x) => x.id === format) || EXPORT_FORMATS[1];
      const data = await api.exportConversation(id);
      const name = fileName(title, f.ext);
      download(name, render(data, f.id), f.mime);
      toast.success(`Exported ${name}`);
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
      toast.success(`Persona: ${personas.find((x) => x.id === id)?.name || id}`);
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

  // A message found by the palette: open its chat, then scroll to the message and wash it with a soft highlight
  const pendingFocus = useRef(null);
  const focusMessage = (id) => {
    const el = messagesRef.current?.querySelector(`[data-message-id="${CSS.escape(id)}"]`);
    if (!el) return false;
    el.setAttribute("data-found", "");
    setTimeout(() => el.removeAttribute("data-found"), 2800);
    // Older turns are laid out lazily (content-visibility), so their real height only appears once they are near. Scrolling
    // moves things, so align again on the next frames until the message stops shifting.
    let last = null;
    let tries = 0;
    const align = () => {
      el.scrollIntoView({ block: "center" });
      const top = el.getBoundingClientRect().top;
      if (top !== last && tries++ < 8) {
        last = top;
        requestAnimationFrame(align);
      }
    };
    align();
    return true;
  };
  const openMessage = async (hit) => {
    if (hit.conversation_id === activeId && active) {
      requestAnimationFrame(() => focusMessage(hit.message_id)); // already open: just go to it
      return;
    }
    pendingFocus.current = hit.message_id;
    await selectConversation(hit.conversation_id);
  };
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id || (phase !== "in" && phase !== "idle") || !messages.length) return;
    pendingFocus.current = null;
    // two frames: let the chat paint and the list settle its own scroll first, then move to the message
    requestAnimationFrame(() => requestAnimationFrame(() => focusMessage(id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, phase]);
  const openPalette = () => {
    shell.closeOverlays();
    setPaletteOpen(true);
  };

  // pane "in" -> idle once its animation is done
  useEffect(() => {
    if (phase !== "in") return;
    const id = setTimeout(() => setPhase("idle"), 260);
    return () => clearTimeout(id);
  }, [phase]);

  const showMsgSkel = useSkeleton(!active || phase === "loading", { min: 0 }); // the 300ms hold is applied where the data arrives (selectConversation)
  // ---- The address follows the screen (see route.js): /c/<id> for a chat, /settings for Settings, / for the welcome screen.
  // Reload and shared links open the right screen, and the browser's back / forward buttons move between them.
  const openedOn = useRef(parseRoute(window.location.pathname)); // what the page was opened on (never changes)
  const bootRoute = useRef(openedOn.current); // the same, until the state has caught up with it (then null)
  const replaceNext = useRef(false);
  const latest = useRef({});
  latest.current = { activeId, settingsOpen, selectConversation, closeChat };

  useEffect(() => {
    // openedOn, not bootRoute: React runs effects twice in development, and by then the effect below has set bootRoute to null
    const r = openedOn.current;
    if (r.kind === "chat") selectConversation(r.id);
    else if (r.kind === "settings") setSettingsOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const want = pathFor({ settingsOpen, chatId: activeId });
    const boot = bootRoute.current;
    if (boot) {
      // Opened on a link: wait until the state has caught up with that address, so the first render cannot overwrite it
      const opened = pathFor({ settingsOpen: boot.kind === "settings", chatId: boot.kind === "chat" ? boot.id : null });
      if (want !== opened) return;
      bootRoute.current = null;
    }
    const cur = window.location.pathname;
    const replace = replaceNext.current;
    replaceNext.current = false;
    if (cur === want) return;
    const hist = window.history;
    if (cur === "/settings" && !settingsOpen) {
      // Settings was closed. If it was opened from the screen we are returning to, step back so Back does not reopen it.
      if (hist.state?.fromApp && hist.state.from === want) hist.back();
      else hist.replaceState(null, "", want);
    } else if (settingsOpen) {
      hist.pushState({ fromApp: true, from: cur }, "", want);
    } else if (replace) {
      hist.replaceState(null, "", want);
    } else {
      hist.pushState(null, "", want);
    }
  }, [activeId, settingsOpen]);

  useEffect(() => {
    const onPop = () => {
      const r = parseRoute(window.location.pathname);
      const { activeId: openId, selectConversation: select, closeChat: close } = latest.current;
      if (r.kind === "settings") {
        setSettingsOpen(true);
        return;
      }
      setSettingsOpen(false);
      if (r.kind === "chat") {
        if (r.id !== openId) select(r.id);
      } else if (r.kind === "home" && openId) {
        close();
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const hasChat = !!activeId;
  const mod = isMac() ? "⌘" : "Ctrl+";
  const keys = { newChat: isMac() ? "⇧⌘O" : "Ctrl+Shift+O", search: `${mod}K` };

  useKeyboardShortcut(",", () => {
    shell.closeOverlays();
    setSettingsOpen((o) => !o);
  });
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
      onOpenKnowledge={() => setKnowledgeOpen(true)}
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
        onClearEmpty: clearEmptyChats,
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
      visible={shell.memoryInline ? shell.memoryOpen : shell.sheetOpen}
    />
  ) : null;

  return (
    <>
      <Shell shell={shell} sidebar={sidebar} rail={rail} memory={memory}>
        <TopBar
          shell={shell}
          scrolled={scrolled}
          hasChat={hasChat}
          active={active}
          personas={personas}
          persona={persona}
          streaming={streaming}
          switching={switching}
          mod={mod}
          onRename={renameChat}
          onPersona={setPersona}
          newPersona={newPersona}
          newMemory={newMemory}
          onMemory={setMemory}
          onExport={(format) => exportChat(activeId, active?.title, format)}
          onShare={() => setSharing(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onOpenPalette={openPalette}
        />

        <div className="stage" data-mode={hasChat ? "chat" : "welcome"}>
          <h1 className="sr-only">{active?.title || "Conversational AI"}</h1>
          <Welcome
            hasChat={hasChat}
            name={user.name}
            personaId={newPersona}
            onSuggest={editMessage}
            conversations={conversations}
            onOpenChat={selectConversation}
            onViewAll={openPalette}
          />

          {hasChat && (
            <div className="content">
              <section className="chat">
                <div className="pane" data-phase={phase}>
                  {!active || phase === "loading" ? (
                    <div className="messages">{showMsgSkel && <MessagesSkeleton />}</div>
                  ) : (
                    <MessageList
                      ref={listRef}
                      scrollRef={messagesRef}
                      onScroll={onMessagesScroll}
                      messages={messages}
                      persona={persona}
                      streaming={streaming}
                      settling={settling}
                      streamText={streamText}
                      marks={streamMarks}
                      pipeline={pipe && pipe.cid === activeId ? pipe : null}
                      turnError={turnError}
                      onRetry={() => turnError && sendContent(turnError.content, undefined, { attachments: turnError.attachments })}
                      onRegenerate={regenerate}
                      onEdit={editMessage}
                      onEditSave={editSaved}
                      learned={learned}
                      onForget={forget}
                    />
                  )}
                </div>
              </section>
            </div>
          )}

          <Composer
            mode={hasChat ? "chat" : "welcome"}
            value={input}
            onChange={updateInput}
            onSend={send}
            onStop={stop}
            streaming={streaming}
            busy={starting}
            enabled={hasChat ? !!active : true}
            personaName={(hasChat ? persona : personas.find((p) => p.id === newPersona))?.name}
            audit={hasChat ? audit : null}
            memoryType={hasChat ? active?.memory_type : newMemory}
            onMemory={setMemory}
            memoryBusy={switching}
            chatKey={activeId || "new"}
            hintsDone={sentOnce}
            attachments={att}
          />
        </div>
      </Shell>
      {sharing && activeId && <ShareDialog key={activeId} chatId={activeId} title={active?.title} onClose={() => setSharing(false)} />}
      {seen.current.settings && (
        <Suspense fallback={null}>
      <SettingsPage
        onPersonasChanged={() => api.personas().then(setPersonas)}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        personas={personas}
        mod={mod}
        keys={keys}
        onChatsChanged={async () => {
          setActiveId(null);
          setActive(null);
          setMessages([]);
          await loadConversations();
        }}
      />        </Suspense>
      )}

      {seen.current.shortcuts && (
        <Suspense fallback={null}>
          <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} mod={mod} keys={keys} />
        </Suspense>
      )}
      {seen.current.knowledge && (
        <Suspense fallback={null}>
          <KnowledgeDialog open={knowledgeOpen} onClose={() => setKnowledgeOpen(false)} />
        </Suspense>
      )}
      {seen.current.palette && (
        <Suspense fallback={null}>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        recent={conversations.filter((c) => !c.is_archived)}
        searchChats={searchChats}
        searchMessages={api.searchMessages}
        onOpenChat={selectConversation}
        onOpenMessage={openMessage}
        actions={[
          { id: "new", label: "New chat", icon: "plus", shortcut: keys.newChat, run: newChat },
          { id: "theme", label: "Toggle theme", icon: "sun", run: () => cycleTheme() },
          { id: "settings", label: "Open settings", icon: "settings", run: () => setSettingsOpen(true) },
          { id: "knowledge", label: "Open knowledge base", icon: "book", run: () => setKnowledgeOpen(true) },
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
      />        </Suspense>
      )}

    </>
  );
}
