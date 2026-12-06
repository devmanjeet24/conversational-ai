import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, IconButton } from "../ui";
import { useTheme } from "../theme";
import { prefersReducedMotion } from "../motion.js";
import { bucketIndex, buildGraph } from "./helpers.js";
import { memoryStore, useMemoryStore } from "./store.js";
import { useDelayed, useReducedMotion } from "./hooks.js";
import GraphList from "./GraphList.jsx";

// The canvas library is big: it loads when the Graph tab is first opened
const GraphCanvas = lazy(() => import("./GraphCanvas.jsx"));

function Ghost() {
  return (
    <svg className="gr-ghost" viewBox="0 0 160 110" width="160" height="110" aria-hidden="true">
      <g className="gr-ghost__edges">
        <path d="M44 74 L84 32" />
        <path d="M84 32 L128 68" />
        <path d="M44 74 L128 68" />
      </g>
      <g className="gr-ghost__nodes">
        <circle cx="44" cy="74" r="9" />
        <circle cx="84" cy="32" r="12" />
        <circle cx="128" cy="68" r="7" />
      </g>
    </svg>
  );
}

// Shown only if the canvas chunk is slow to arrive (> 150ms): a plain circle outline
function Pending() {
  const show = useDelayed(true, 150);
  if (!show) return null;
  return (
    <div className="gr-pending" role="status" aria-label="Loading graph">
      <svg viewBox="0 0 80 80" width="80" height="80" aria-hidden="true">
        <circle cx="40" cy="40" r="30" />
      </svg>
    </div>
  );
}

export default function GraphTab({ graph, entities, loaded, memoryType, visible }) {
  const { resolved } = useTheme();
  const reduced = useReducedMotion();
  const hiddenTypes = useMemoryStore((s) => s.hiddenTypes);
  const hoverKey = useMemoryStore((s) => s.hoveredKey);
  const focus = useMemoryStore((s) => s.focus);

  const built = useMemo(() => buildGraph(graph, entities), [graph, entities]);
  const typeCounts = useMemo(() => {
    const m = new Map();
    for (const n of built.nodes) m.set(n.type, (m.get(n.type) || 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [built]);
  const nodes = useMemo(() => built.nodes.filter((n) => !hiddenTypes.has(n.type)), [built, hiddenTypes]);
  const links = useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id));
    return built.links.filter((l) => ids.has(l.source) && ids.has(l.target));
  }, [built, nodes]);

  const [view, setView] = useState("graph");
  const [selectedId, setSelectedId] = useState(null);
  const [full, setFull] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [docVisible, setDocVisible] = useState(!document.hidden);
  const [inView, setInView] = useState(true);
  const store = useRef({ objs: new Map(), first: true }); // node positions survive the move into the full-screen view
  const [wrapH, setWrapH] = useState(0);
  const api = useRef(null);
  const wrap = useRef(null);
  const box = useRef(null);
  const stage = useRef(null);

  // Size the canvas to its box (also while it grows into the full-screen view)
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) }));
    ro.observe(el);
    setSize({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) });
    return () => ro.disconnect();
  }, [view, full, nodes.length === 0]);
  useEffect(() => {
    const on = () => setDocVisible(!document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const byKey = useMemo(() => new Map(nodes.map((n) => [n.key, n])), [nodes]);
  const selected = selectedId ? byId.get(selectedId) : null;
  useEffect(() => {
    if (selectedId && !byId.has(selectedId)) setSelectedId(null);
  }, [byId, selectedId]);

  // "Show in graph" from the Entities tab
  useEffect(() => {
    if (!focus) return;
    const n = byKey.get(focus.key);
    if (!n) return;
    setView("graph");
    setSelectedId(n.id);
    const id = setTimeout(() => api.current?.focusNode(n.id), 120);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);

  // Full screen: the box grows from where it sits (clip-path), Esc or the scrim closes it
  const animateFull = (opening) => {
    const el = box.current;
    const ph = wrap.current;
    if (!el || !ph || reduced || prefersReducedMotion()) return Promise.resolve();
    const ease = getComputedStyle(document.documentElement).getPropertyValue("--ease-out").trim() || "cubic-bezier(.22,1,.36,1)";
    const r = ph.getBoundingClientRect();
    const f = el.getBoundingClientRect();
    const inset = `inset(${r.top - f.top}px ${f.right - r.right}px ${f.bottom - r.bottom}px ${r.left - f.left}px round 0px)`;
    const open = "inset(0px 0px 0px 0px round 14px)";
    const anim = el.animate(opening ? [{ clipPath: inset }, { clipPath: open }] : [{ clipPath: open }, { clipPath: inset }], { duration: 320, easing: ease, fill: "both" });
    return anim.finished.then(() => opening && anim.cancel()).catch(() => {});
  };
  const openFull = () => {
    setWrapH(wrap.current?.getBoundingClientRect().height || 0);
    setFull(true);
  };
  const closeFull = async () => {
    await animateFull(false);
    setFull(false);
  };
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (full) {
      animateFull(true);
      box.current?.querySelector('[data-fs-toggle]')?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full]);
  useEffect(() => {
    if (!full) return;
    const on = (e) => {
      if (e.key === "Escape") closeFull();
      if (e.key === "Tab" && box.current) {
        const f = [...box.current.querySelectorAll("button:not(:disabled), [href], input, [tabindex]:not([tabindex='-1'])")].filter((n) => n.offsetParent !== null);
        if (!f.length) return;
        const firstEl = f[0];
        const lastEl = f[f.length - 1];
        if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
        else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
      }
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full]);

  const pick = useCallback((id) => {
    setSelectedId(id);
    setView("graph");
    setTimeout(() => api.current?.focusNode(id, 2), 80);
  }, []);

  const empty = loaded && graph.links.length === 0;
  if (empty)
    return (
      <div className="gr-empty">
        <Ghost />
        <p className="mem-empty">Entities and relations will appear as you chat.{memoryType !== "kg" ? " Relations are collected by Knowledge graph memory." : ""}</p>
      </div>
    );
  if (!loaded) return <Pending />;

  const relations = selected ? built.links.filter((l) => l.source === selected.id || l.target === selected.id) : [];
  const paused = !visible || !docVisible || !inView;

  const panel = (
    <>
      {full && <div className="gr-scrim" onClick={closeFull} aria-hidden="true" />}
      <div className="gr" ref={box} data-full={full || undefined} role={full ? "dialog" : undefined} aria-label={full ? "Knowledge graph" : undefined}>
        <div className="gr-bar">
          <div className="gr-switch" role="group" aria-label="View">
            <button type="button" className="ui-gr-seg" aria-pressed={view === "graph"} onClick={() => setView("graph")}>Graph</button>
            <button type="button" className="ui-gr-seg" aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
          </div>
          <div className="gr-tools" role="toolbar" aria-label="Graph controls">
            <IconButton size="sm" label="Fit to view" disabled={view !== "graph"} onClick={() => api.current?.fit()}><Icon name="fit" /></IconButton>
            <IconButton size="sm" label="Zoom in" disabled={view !== "graph"} onClick={() => api.current?.zoomBy(1.4)}><Icon name="zoomIn" /></IconButton>
            <IconButton size="sm" label="Zoom out" disabled={view !== "graph"} onClick={() => api.current?.zoomBy(1 / 1.4)}><Icon name="zoomOut" /></IconButton>
            <IconButton size="sm" data-fs-toggle="" label={full ? "Exit full screen" : "Full screen"} onClick={full ? closeFull : openFull}><Icon name={full ? "minimize" : "maximize"} /></IconButton>
          </div>
        </div>

        {view === "graph" ? (
          <div className="gr-stage" ref={stage} data-has-sel={selected ? "true" : undefined}>
            {size.w > 0 && size.h > 0 && (
              <Suspense fallback={<Pending />}>
                <GraphCanvas
                  ref={api}
                  store={store}
                  nodes={nodes}
                  links={links}
                  width={size.w}
                  height={size.h}
                  selectedId={selectedId}
                  hoverKey={hoverKey}
                  reduced={reduced}
                  paused={paused}
                  theme={resolved}
                  onSelect={setSelectedId}
                  onHover={(k) => memoryStore.hover(k)}
                  onDouble={(id) => {
                    setSelectedId(id);
                    api.current?.neighbourhood(id);
                  }}
                  onBackground={() => setSelectedId(null)}
                />
              </Suspense>
            )}
          {selected && view === "graph" && (
            <aside className="gr-sheet" aria-label={`Details for ${selected.label}`}>
              <div className="gr-sheet__head">
                <span className="gr-sheet__name" data-entity={bucketIndex(selected.type)}>
                  <span className="mem-dot" aria-hidden="true" />
                  {selected.label}
                </span>
                <span className="gr-sheet__type">{selected.type}</span>
                <IconButton size="sm" label="Close details" onClick={() => setSelectedId(null)}><Icon name="close" /></IconButton>
              </div>
              {selected.description && <p className="gr-sheet__desc">{selected.description}</p>}
              <ul className="gr-sheet__rels">
                {relations.map((l, i) => {
                  const out = l.source === selected.id;
                  const other = byId.get(out ? l.target : l.source)?.label || (out ? l.target : l.source);
                  return (
                    <li key={i}>
                      <span className="gr-sheet__dir" aria-hidden="true">{out ? "→" : "←"}</span>
                      <span className="gr-sheet__rel">{l.label}</span>
                      <button type="button" className="ui-mem-link" onClick={() => pick(out ? l.target : l.source)}>{other}</button>
                    </li>
                  );
                })}
              </ul>
            </aside>
          )}
          </div>
        ) : (
          <div className="gr-listbox">
            <GraphList nodes={built.nodes} links={built.links} onPick={pick} />
          </div>
        )}

        <div className="gr-legend mem-filters" role="group" aria-label="Filter by type">
          {typeCounts.map(([t, n]) => (
            <button key={t} type="button" className="ui-mem-filter" data-entity={bucketIndex(t)} aria-pressed={!hiddenTypes.has(t)} onClick={() => memoryStore.toggleType(t)}>
              <span className="mem-dot" aria-hidden="true" />
              {t} <span className="mem-count">{n}</span>
            </button>
          ))}
        </div>

      </div>
    </>
  );

  return (
    <div className="gr-wrap" ref={wrap} style={full ? { height: wrapH } : undefined}>
      {full ? createPortal(panel, document.body) : panel}
    </div>
  );
}
