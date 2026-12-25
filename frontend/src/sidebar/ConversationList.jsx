import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon, IconButton } from "../ui";
import { Menu } from "../ui/Menu.jsx";
import { prefersReducedMotion } from "../motion.js";
import { useStuck } from "../scroll.js";
import { useSkeleton } from "../hooks.js";
import { SidebarSkeleton } from "../shell/Skeleton.jsx";
import { EmptyChatsArt } from "./EmptyArt.jsx";
import { groupConversations } from "./grouping.js";
import { MEMORY_TYPES } from "../memoryTypes.js";
import { isBlankChat } from "../welcome/helpers.js";

// More chats than this and the list renders only the rows near the viewport
export const VIRTUAL_MIN = 200;
const FLIP_MS = 200; // rows moving between groups
const SLIDE_MS = 320; // the selection marker sliding between rows
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Position of `el` inside `root` from layout only (offsetTop ignores transforms, so a running animation cannot skew it).
function layoutTop(el, root) {
  let top = 0;
  for (let n = el; n && n !== root; n = n.offsetParent) top += n.offsetTop;
  return top;
}

// Hover / focus hint for a row: the chat's full title and its "entity · 4 msgs" line. Top layer, so the list cannot clip it.
function useRowHint() {
  const ref = useRef(null);
  const timer = useRef(null);
  const [hint, setHint] = useState(null);

  const hide = useCallback(() => {
    clearTimeout(timer.current);
    setHint(null);
  }, []);
  const show = useCallback((el, title, meta, delay) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setHint({ title, meta, rect: el.getBoundingClientRect() }), delay);
  }, []);

  useLayoutEffect(() => {
    const pop = ref.current;
    if (!pop) return;
    if (!hint) {
      if (pop.matches(":popover-open")) pop.hidePopover();
      return;
    }
    if (!pop.matches(":popover-open")) pop.showPopover();
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    const r = hint.rect;
    let left = r.right + 8;
    if (left + w > window.innerWidth - 8) left = Math.max(8, r.left - w - 8);
    const top = Math.max(8, Math.min(r.top + r.height / 2 - h / 2, window.innerHeight - h - 8));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }, [hint]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const node = (
    <div ref={ref} popover="manual" role="presentation" className="sb-hint" aria-hidden="true">
      {hint && (
        <>
          <span className="sb-hint__title">{hint.title}</span>
          <span className="sb-hint__meta">{hint.meta}</span>
        </>
      )}
    </div>
  );
  return { show, hide, node };
}

function Row({ conv, active, streaming, collapsed, renaming, intro, index, groupPinned, hint, onSelect, onPin, onArchive, onDelete, onStartRename, onRename, onCancelRename, onExport, archivedView }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const mainRef = useRef(null);
  const done = useRef(false);
  const meta = `${MEMORY_TYPES.find((m) => m.id === conv.memory_type)?.label ?? conv.memory_type} memory · ${conv.message_count} msgs`;

  useEffect(() => {
    if (renaming) done.current = false;
  }, [renaming]);

  const finishRename = (el, save) => {
    if (done.current) return;
    done.current = true;
    const value = el.value.trim();
    if (save && value && value !== conv.title) onRename(conv.id, value);
    else onCancelRename();
    requestAnimationFrame(() => mainRef.current?.focus({ preventScroll: true }));
  };

  const items = [
    { label: "Rename", icon: "rename", onSelect: () => onStartRename(conv.id) },
    { label: conv.is_pinned ? "Unpin" : "Pin", icon: conv.is_pinned ? "unpin" : "pin", onSelect: () => onPin(conv.id), disabled: archivedView },
    { label: conv.is_archived ? "Unarchive" : "Archive", icon: "archive", onSelect: () => onArchive(conv.id) },
    { label: "Export", icon: "export", onSelect: () => onExport(conv.id, conv.title) },
    { type: "separator" },
    { label: "Delete", icon: "delete", danger: true, onSelect: () => onDelete(conv.id) },
  ];

  return (
    <li
      className={["conv", "sb-row", intro && "stagger-in"].filter(Boolean).join(" ")}
      data-id={conv.id}
      data-active={active || undefined}
      data-collapsed={collapsed || undefined}
      data-menu-open={menuOpen || undefined}
      data-renaming={renaming || undefined}
      style={{ "--i": index }}
      inert={collapsed ? "" : undefined}
    >
      <div className="sb-row__clip">
        <div className="sb-row__inner">
          {active && <span className="sb-ind" aria-hidden="true" />}
          {renaming ? (
            <div className="sb-row__main sb-row__main--edit">
              <input
                className="sb-rename"
                aria-label="Chat name"
                defaultValue={conv.title}
                maxLength={120}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") finishRename(e.currentTarget, true);
                  else if (e.key === "Escape") finishRename(e.currentTarget, false);
                }}
                onBlur={(e) => finishRename(e.currentTarget, true)}
              />
            </div>
          ) : (
            <>
              <button
                ref={mainRef}
                type="button"
                className="sb-row__main"
                aria-current={active ? "true" : undefined}
                onClick={() => {
                  hint.hide();
                  onSelect(conv.id);
                }}
                onPointerEnter={(e) => e.pointerType === "mouse" && hint.show(e.currentTarget, conv.title, meta, 500)}
                onPointerLeave={hint.hide}
                onFocus={(e) => e.currentTarget.matches(":focus-visible") && hint.show(e.currentTarget, conv.title, meta, 300)}
                onBlur={hint.hide}
              >
                {streaming ? <span className="sb-dot" role="img" aria-label="Replying" /> : <span className="type-dot sb-mem" data-mem={conv.memory_type} aria-hidden="true" />}
                <span className="sb-row__title">{conv.title}</span>
                {conv.is_pinned && !archivedView && <Icon name="pin" size={12} className="sb-pin" aria-hidden="true" />}
                <span className="sr-only">, {meta}</span>
              </button>
              <div className="sb-row__actions">
                {!archivedView && (
                  <IconButton label={conv.is_pinned ? `Unpin ${conv.title}` : `Pin ${conv.title}`} size="sm" onClick={() => onPin(conv.id)}>
                    <Icon name={conv.is_pinned ? "unpin" : "pin"} />
                  </IconButton>
                )}
                <Menu
                  label={`Actions for ${conv.title}`}
                  items={items}
                  align="end"
                  onOpenChange={setMenuOpen}
                  trigger={(p) => (
                    <IconButton {...p} label={`More actions for ${conv.title}`} size="sm">
                      <Icon name="more" />
                    </IconButton>
                  )}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

export default function ConversationList({
  conversations: allConversations,
  loading,
  activeId,
  streamingId,
  collapsedIds,
  archivedView,
  viewKey,
  onSelect,
  onPin,
  onArchive,
  onDelete,
  onRename,
  onExport,
  onClearEmpty,
}) {
  // Blank chats stay out of the list (the open one stays, so it never vanishes under you); a note at the end offers to clear them
  const blanks = useMemo(() => (archivedView ? [] : allConversations.filter((c) => isBlankChat(c) && c.id !== activeId && !c.is_pinned)), [allConversations, archivedView, activeId]);
  const conversations = useMemo(() => (blanks.length ? allConversations.filter((c) => !blanks.includes(c)) : allConversations), [allConversations, blanks]);
  const scrollRef = useRef(null);
  const [fade, setFade] = useState("none");
  useStuck(scrollRef, ".sb-group__label", [conversations]);
  const showSkel = useSkeleton(loading); // after 150ms, and then for at least 300ms

  // A row that was just added opens like the removal collapses (grid-template-rows 0fr -> 1fr + fade): it renders collapsed for two frames
  const seen = useRef(null);
  const [entering, setEntering] = useState(() => new Set());
  useLayoutEffect(() => {
    seen.current = null;
  }, [viewKey]);
  useLayoutEffect(() => {
    if (!conversations.length) return undefined;
    if (seen.current === null) {
      seen.current = new Set(conversations.map((c) => c.id));
      return undefined;
    }
    const fresh = conversations.map((c) => c.id).filter((id) => !seen.current.has(id));
    fresh.forEach((id) => seen.current.add(id));
    if (!fresh.length || prefersReducedMotion()) return undefined;
    setEntering(new Set(fresh));
    let r2 = 0;
    const r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => setEntering(new Set()));
    });
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
    };
  }, [conversations]);
  const groups = useMemo(() => groupConversations(conversations, { pinned: !archivedView }), [conversations, archivedView]);
  const [renamingId, setRenamingId] = useState(null);
  const [intro, setIntro] = useState(true);

  // Windowing for long lists (> VIRTUAL_MIN chats): only the rows near the viewport are in the DOM; the rest are spacers of the same height.
  const virtual = conversations.length > VIRTUAL_MIN;
  const [win, setWin] = useState({ top: 0, h: 800 });
  const [metrics, setMetrics] = useState({ pitch: 38, over: 34 }); // row pitch (height + gap) and per-group overhead (label, padding)
  const winRaf = useRef(0);
  const onWinScroll = () => {
    if (!virtual || winRaf.current) return;
    winRaf.current = requestAnimationFrame(() => {
      winRaf.current = 0;
      const el = scrollRef.current;
      if (el) setWin({ top: el.scrollTop, h: el.clientHeight });
    });
  };
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!virtual || !el) return;
    setWin({ top: el.scrollTop, h: el.clientHeight });
    const rows = el.querySelectorAll("li.sb-row");
    const sec = el.querySelector(".sb-group");
    if (rows.length >= 2 && sec) {
      const pitch = rows[1].offsetTop - rows[0].offsetTop;
      const list = sec.querySelector(".sb-group__list");
      // Everything in the group that is not the list. (The list itself holds spacers for the rows that are not rendered, so it must be left out.)
      if (pitch > 20) setMetrics((m) => ({ pitch, over: Math.max(0, sec.offsetHeight - list.offsetHeight) || m.over }));
    }
  }, [virtual, groups.length, conversations.length, loading, showSkel]); // the list is only there to measure once the skeleton is gone
  const hint = useRowHint();
  const tops = useRef(new Map()); // id -> layout top at the last render
  const indTop = useRef(null);
  const lastActive = useRef(activeId);

  const visibleCount = conversations.filter((c) => !collapsedIds.has(c.id)).length;

  // Rows fade in with a stagger on first show and when the Chats / Archived view changes, never on a later reorder
  useEffect(() => {
    setIntro(true);
    const id = setTimeout(() => setIntro(false), 700);
    return () => clearTimeout(id);
  }, [viewKey]);

  // Edge fades: only in a direction that has more content
  const updateFade = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const up = el.scrollTop > 2;
    const down = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
    setFade(up && down ? "both" : up ? "top" : down ? "bottom" : "none");
  }, []);
  useLayoutEffect(updateFade, [updateFade, groups, collapsedIds]);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateFade);
    ro.observe(el);
    return () => ro.disconnect();
  }, [updateFade]);

  // Layout animations (FLIP, transform only): rows that changed place slide to it; the selection marker slides between rows.
  useLayoutEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const calm = prefersReducedMotion();
    const next = new Map();
    root.querySelectorAll("li.sb-row").forEach((li) => {
      const id = li.dataset.id;
      const top = layoutTop(li, root);
      next.set(id, top);
      const before = tops.current.get(id);
      if (!calm && before != null && Math.abs(before - top) > 1 && !li.hasAttribute("data-collapsed")) {
        li.animate([{ transform: `translateY(${before - top}px)` }, { transform: "none" }], { duration: FLIP_MS, easing: cssVar("--ease-out") });
      }
    });
    tops.current = next;

    const ind = root.querySelector(".sb-ind");
    const top = ind ? layoutTop(ind, root) : null;
    if (!calm && ind && indTop.current != null && lastActive.current !== activeId && Math.abs(indTop.current - top) > 1) {
      ind.animate([{ transform: `translateY(${indTop.current - top}px)` }, { transform: "none" }], { duration: SLIDE_MS, easing: cssVar("--ease-spring") || "ease-out" });
    }
    indTop.current = top;
    lastActive.current = activeId;
  });

  // Up / Down move between rows
  const onKeyDown = (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const mains = [...scrollRef.current.querySelectorAll("li.sb-row:not([data-collapsed]) .sb-row__main")].filter((n) => n.tagName === "BUTTON");
    const i = mains.indexOf(document.activeElement);
    if (i === -1) return;
    e.preventDefault();
    mains[Math.max(0, Math.min(mains.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))].focus();
  };

  let rowIndex = -1;
  if (showSkel) return <div className="sb-scroll"><SidebarSkeleton /></div>;
  if (loading) return <div className="sb-scroll" />;
  return (
    <div className="sb-scroll" ref={scrollRef} data-fade={fade} onScroll={() => { updateFade(); hint.hide(); onWinScroll(); }} onKeyDown={onKeyDown}>
      {visibleCount === 0 ? (
        <div className="sb-empty fade-in">
          {archivedView ? (
            <p>Nothing archived</p>
          ) : (
            <>
              <EmptyChatsArt />
              <p>No chats yet. Start one above.</p>
            </>
          )}
        </div>
      ) : null}
      {(() => {
        let y = 0; // estimated top of the group in the scroll content
        return groups.map((g) => {
          const allCollapsed = g.items.every((c) => collapsedIds.has(c.id));
          const n = g.items.length;
          let lo = 0;
          let hi = n;
          if (virtual) {
            const pad = 10 * metrics.pitch; // overscan
            lo = Math.max(0, Math.floor((win.top - pad - y - metrics.over) / metrics.pitch));
            hi = Math.min(n, Math.ceil((win.top + win.h + pad - y - metrics.over) / metrics.pitch));
            if (hi < lo) hi = lo;
            y += metrics.over + n * metrics.pitch;
          }
          const base = rowIndex + 1;
          rowIndex += n;
          return (
            <section className="sb-group" key={g.id} data-empty={allCollapsed || undefined} aria-labelledby={`sb-g-${g.id}`}>
              <div className="sb-group__clip">
              <h3 className="sb-group__label" id={`sb-g-${g.id}`}>{g.label}</h3>
              <ul className="sb-group__list">
                {lo > 0 && <li className="sb-spacer" aria-hidden="true" style={{ height: lo * metrics.pitch }} />}
                {g.items.slice(lo, hi).map((c, k) => {
                  const idx = base + lo + k;
                  return (
                    <Row
                      key={c.id}
                      conv={c}
                      active={c.id === activeId}
                      streaming={c.id === streamingId}
                      collapsed={collapsedIds.has(c.id) || entering.has(c.id)}
                      renaming={renamingId === c.id}
                      intro={intro}
                      index={idx < 10 ? idx : 0}
                      hint={hint}
                      archivedView={archivedView}
                      onSelect={onSelect}
                      onPin={onPin}
                      onArchive={onArchive}
                      onDelete={onDelete}
                      onExport={onExport}
                      onStartRename={setRenamingId}
                      onCancelRename={() => setRenamingId(null)}
                      onRename={(id, title) => {
                        setRenamingId(null);
                        onRename(id, title);
                      }}
                    />
                  );
                })}
                {hi < n && <li className="sb-spacer" aria-hidden="true" style={{ height: (n - hi) * metrics.pitch }} />}
              </ul>
              </div>
            </section>
          );
        });
      })()}
      {blanks.length > 0 && (
        <div className="sb-blanks" role="note">
          <span>{blanks.length} empty {blanks.length === 1 ? "chat" : "chats"}</span>
          <button type="button" className="sb-blanks__clear ui-btn ui-btn--ghost ui-btn--sm" aria-label="Clear empty chats" title="Hidden from the list. Clear deletes them." onClick={() => onClearEmpty?.(blanks.map((c) => c.id))}>
            Clear
          </button>
        </div>
      )}
      {hint.node}
    </div>
  );
}
