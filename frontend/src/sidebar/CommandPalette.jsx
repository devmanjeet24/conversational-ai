import { useEffect, useMemo, useRef, useState } from "react";
import { AiAvatar, Icon, Kbd } from "../ui";
import { groupLabelOf, matchRanges, softRanges, splitByRanges, timeLabel } from "./grouping.js";

const EXIT_MS = 120;
const DEBOUNCE_MS = 150;

function Highlight({ text, ranges }) {
  return splitByRanges(text, ranges).map((p, i) => (p.match ? <mark key={i} className="pal-mark">{p.text}</mark> : <span key={i}>{p.text}</span>));
}

// Command palette on a native modal <dialog> (top layer, inert page, focus trap, Esc).
// Props:
//   open, onClose
//   recent        chats shown before anything is typed
//   searchChats   async (query) -> chats        (the backend matches titles)
//   searchMessages async (query) -> hits        (messages that contain the words: { message_id, conversation_id, conversation_title, snippet, ... })
//   onOpenChat(id)   onOpenMessage(hit)
//   actions       [{ id, label, icon, shortcut, run }]
//   personas      [{ id, name }]  currentPersonaId   onPersona(id)
//   memoryTypes   [{ id, label }] currentMemory      onMemory(id)   scope: "this chat" | "new chats"
export default function CommandPalette({ open, onClose, recent, searchChats, searchMessages, onOpenChat, onOpenMessage, actions, personas, currentPersonaId, onPersona, memoryTypes, currentMemory, onMemory, scope }) {
  const dialogRef = useRef(null);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const afterClose = useRef(null);
  const [phase, setPhase] = useState("closed"); // closed | open | closing
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [found, setFound] = useState(null); // backend results for the current query (null = none yet)
  const [msgHits, setMsgHits] = useState([]); // message matches for the current query
  const [searchedFor, setSearchedFor] = useState(null); // the query `found` answers
  const seq = useRef(0);
  const q = query.trim();

  // Open / close with an exit animation. After it, run what the user picked.
  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && phase !== "open") {
      // Reopened while the exit animation still runs: do what was picked, then start from a clean palette
      const run = afterClose.current;
      afterClose.current = null;
      run?.();
      setQuery("");
      setActive(0);
      setFound(null);
      setMsgHits([]);
      setSearchedFor(null);
      setPhase("open"); // also cancels a close that is still animating
      if (!d.open) d.showModal();
    } else if (!open && phase === "open") {
      setPhase("closing");
    }
  }, [open, phase]);

  // The timer lives in its own effect: the effect above re-runs when the phase changes and would cancel it
  useEffect(() => {
    if (phase !== "closing") return;
    const d = dialogRef.current;
    const id = setTimeout(() => {
      if (d?.open) d.close();
      setPhase("closed");
      const run = afterClose.current;
      afterClose.current = null;
      run?.();
    }, EXIT_MS);
    return () => clearTimeout(id);
  }, [phase]);

  // Chat search: debounced 150ms; the newest query wins
  useEffect(() => {
    if (phase !== "open" || !q) {
      setFound(null);
      setMsgHits([]);
      setSearchedFor(null);
      return;
    }
    const mine = ++seq.current;
    const id = setTimeout(async () => {
      // Chat titles and message text are searched together; one failing must not hide the other. One letter is too vague for messages.
      const [res, msgs] = await Promise.all([
        searchChats(q).catch(() => []),
        searchMessages && q.length >= 2 ? searchMessages(q).catch(() => []) : [],
      ]);
      if (mine === seq.current) {
        setFound(res);
        setMsgHits(msgs);
        setSearchedFor(q);
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [q, phase, searchChats, searchMessages]);

  const sections = useMemo(() => {
    const now = new Date();
    const filterBy = (list, label) => list.map((x) => ({ x, ranges: q ? matchRanges(label(x), q) : [] })).filter((r) => r.ranges !== null);
    // While the backend answers, the loaded chats are filtered on the spot; the answer then adds archived chats
    const pool = found ?? recent;
    const chatList = q ? pool.filter((c) => matchRanges(c.title, q) !== null) : recent.slice(0, 5);
    const chats = chatList.map((c) => ({
      id: `chat-${c.id}`,
      kind: "chat",
      label: c.title,
      ranges: q ? matchRanges(c.title, q) || [] : [],
      sub: `${groupLabelOf(c, now)} · ${timeLabel(c.updated_at, now)}`,
      run: () => onOpenChat(c.id),
    }));
    const messages = q && searchedFor === q
      ? msgHits.slice(0, 8).map((h) => ({
          id: `msg-${h.message_id}`,
          kind: "message",
          label: h.snippet,
          ranges: softRanges(h.snippet, q),
          sub: h.conversation_title,
          run: () => onOpenMessage?.(h),
        }))
      : [];
    const acts = filterBy(actions, (a) => a.label).map(({ x, ranges }) => ({ id: `act-${x.id}`, kind: "action", label: x.label, ranges, icon: x.icon, shortcut: x.shortcut, run: x.run }));
    const pers = filterBy(personas, (p) => p.name).map(({ x, ranges }) => ({ id: `per-${x.id}`, kind: "persona", label: x.name, ranges, persona: x.name, current: x.id === currentPersonaId, sub: scope, run: () => onPersona(x.id) }));
    const mems = filterBy(memoryTypes, (m) => m.label).map(({ x, ranges }) => ({ id: `mem-${x.id}`, kind: "memory", label: x.label, ranges, current: x.id === currentMemory, sub: scope, run: () => onMemory(x.id) }));
    return [
      { id: "chats", title: "Chats", items: chats },
      { id: "messages", title: "Messages", items: messages },
      { id: "actions", title: "Actions", items: acts },
      { id: "personas", title: "Personas", items: pers },
      { id: "memory", title: "Memory types", items: mems },
    ].filter((s) => s.items.length);
  }, [q, found, msgHits, searchedFor, recent, actions, personas, memoryTypes, currentPersonaId, currentMemory, scope, onOpenChat, onOpenMessage, onPersona, onMemory]);

  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);

  // The first result is always selected
  useEffect(() => setActive(0), [q, found, msgHits]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, flat]);

  const choose = (item) => {
    if (!item) return;
    afterClose.current = item.run;
    onClose();
  };

  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (flat.length) setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + flat.length) % flat.length);
    } else if (e.key === "Home" || e.key === "End") {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setActive(e.key === "Home" ? 0 : Math.max(0, flat.length - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(flat[active]);
    }
  };

  const noResults = q && searchedFor === q && flat.length === 0;
  let n = -1;

  return (
    <dialog
      ref={dialogRef}
      className="palette"
      aria-label="Search chats and commands"
      data-closing={phase === "closing" || undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {phase !== "closed" && (
        <div className="pal" onKeyDown={onKeyDown}>
          <div className="pal__input">
            <Icon name="search" size="bar" />
            <input
              ref={inputRef}
              role="combobox"
              aria-expanded="true"
              aria-controls="pal-list"
              aria-activedescendant={flat[active] ? `pal-${flat[active].id}` : undefined}
              aria-autocomplete="list"
              aria-label="Search chats and commands"
              placeholder="Search chats and messages, or type a command"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
            />
          </div>
          <div className="pal__list" id="pal-list" role="listbox" aria-label="Results" ref={listRef}>
            {sections.map((s) => (
              <div role="group" aria-labelledby={`pal-h-${s.id}`} key={s.id} className="pal__group">
                <div className="pal__head" id={`pal-h-${s.id}`}>{s.title}</div>
                {s.items.map((it) => {
                  n += 1;
                  const i = n;
                  return (
                    <div
                      key={it.id}
                      id={`pal-${it.id}`}
                      role="option"
                      aria-selected={i === active}
                      className={it.kind === "message" ? "pal__item pal__item--msg" : "pal__item"}
                      onPointerMove={() => i !== active && setActive(i)}
                      onClick={() => choose(it)}
                    >
                      <span className="pal__icon">
                        {it.kind === "action" && <Icon name={it.icon} />}
                        {it.kind === "chat" && <Icon name="menu" />}
                        {it.kind === "message" && <Icon name="fileText" />}
                        {it.kind === "persona" && <AiAvatar name={it.persona} size={18} />}
                        {it.kind === "memory" && <Icon name="memory" />}
                      </span>
                      <span className="pal__label"><Highlight text={it.label} ranges={it.ranges} /></span>
                      {it.sub && <span className={it.kind === "message" ? "pal__sub pal__sub--chat" : "pal__sub"}>{it.sub}</span>}
                      {it.current && <Icon name="check" className="pal__check" />}
                      {it.shortcut && <Kbd aria-hidden="true">{it.shortcut}</Kbd>}
                    </div>
                  );
                })}
              </div>
            ))}
            {noResults && (
              <div className="pal__empty" role="status">
                <p>No chats or messages match your search</p>
                <button type="button" className="pal__clear" onClick={() => { setQuery(""); inputRef.current?.focus(); }}>Clear</button>
              </div>
            )}
          </div>
          <div className="pal__foot" aria-hidden="true">
            <span><Kbd>↑</Kbd><Kbd>↓</Kbd> move</span>
            <span><Kbd>Enter</Kbd> open</span>
            <span><Kbd>Esc</Kbd> close</span>
          </div>
        </div>
      )}
    </dialog>
  );
}
