import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api";
import { Icon, IconButton, Menu, Tooltip } from "../ui";
import { Skeleton } from "../shell/Skeleton.jsx";
import { MEMORY_NOTE, MEMORY_TYPES, memoryItems } from "../memoryTypes.js";
import { memoryStore, useMemoryStore } from "./store.js";
import { norm } from "./helpers.js";
import { useDelayed } from "./hooks.js";
import { useEdgeFade, useStuck } from "../scroll.js";
import EntitiesTab from "./EntitiesTab.jsx";
import SummaryTab from "./SummaryTab.jsx";
import BufferView from "./BufferView.jsx";
import GraphTab from "./GraphTab.jsx";

const TAB_ORDER = ["entities", "graph", "summary", "buffer"];
// Which tab each memory type actually fills
const USED_BY = { entity: "entities", kg: "graph", summary: "summary", buffer: "buffer" };

function ListSkeleton() {
  return (
    <div className="mem-skel" role="status" aria-label="Loading memory">
      {[62, 80, 48, 72, 56].map((w, i) => (
        <div key={i} className="mem-skel__row">
          <Skeleton w={8} h={8} r="var(--r-full)" />
          <div className="mem-skel__text">
            <Skeleton w={`${w}%`} h={13} />
            <Skeleton w={`${Math.min(96, w + 18)}%`} h={11} />
          </div>
        </div>
      ))}
    </div>
  );
}

// The right-hand Memory panel: Entities / Graph / Summary (and the Buffer window for Buffer memory).
export default function MemoryPanel({ conversationId, refreshKey, memoryType, onMemoryType, memoryBusy, onClose, visible = true }) {
  const typeLabel = (MEMORY_TYPES.find((m) => m.id === memoryType) || MEMORY_TYPES[0]).label;
  const tabs = memoryType === "buffer" ? TAB_ORDER : TAB_ORDER.filter((t) => t !== "buffer");
  const home = USED_BY[memoryType] || "entities";

  const [tab, setTab] = useState(home);
  const [dir, setDir] = useState(0);
  const [entities, setEntities] = useState([]);
  const [graph, setGraph] = useState({ nodes: [], links: [] });
  const [summary, setSummary] = useState(null);
  const [buffer, setBuffer] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [history, setHistory] = useState([]); // earlier summary texts seen while this chat was open
  const [openN, setOpenN] = useState(0);
  const loadSeq = useRef(0);
  const lastSummary = useRef(null);
  const tabRequest = useMemoryStore((s) => s.tabRequest);

  const go = useCallback(
    (next) => {
      setTab((cur) => {
        if (cur === next) return cur;
        setDir(Math.sign(TAB_ORDER.indexOf(next) - TAB_ORDER.indexOf(cur)));
        return next;
      });
    },
    []
  );

  // a different chat or memory type starts on the tab that type fills
  useEffect(() => {
    setDir(0);
    setTab(USED_BY[memoryType] || "entities");
  }, [conversationId, memoryType]);

  // a different chat: forget everything about the last one
  useEffect(() => {
    memoryStore.reset();
    setLoaded(false);
    setEntities([]);
    setGraph({ nodes: [], links: [] });
    setSummary(null);
    setBuffer(null);
    setHistory([]);
    lastSummary.current = null;
  }, [conversationId]);

  useEffect(() => {
    if (tabRequest) go(tabRequest.tab);
  }, [tabRequest, go]);

  // content staggers in each time the panel opens
  const wasVisible = useRef(visible);
  useEffect(() => {
    if (visible && !wasVisible.current) setOpenN((n) => n + 1);
    wasVisible.current = visible;
  }, [visible]);

  useEffect(() => {
    if (!conversationId) return;
    const seq = ++loadSeq.current;
    const wantBuffer = memoryType === "buffer";
    Promise.all([
      api.entities(conversationId).catch(() => []),
      api.graph(conversationId).catch(() => ({ nodes: [], links: [] })),
      api.summary(conversationId).catch(() => null),
      wantBuffer ? api.buffer(conversationId).catch(() => null) : Promise.resolve(null),
    ]).then(([e, g, s, b]) => {
      if (seq !== loadSeq.current) return;
      setEntities(e);
      memoryStore.setEntities(e);
      setGraph(g);
      setBuffer(b);
      const prev = lastSummary.current;
      if (prev?.running_summary && s?.running_summary && prev.running_summary !== s.running_summary)
        setHistory((h) => [{ at: prev.updated_at, text: prev.running_summary }, ...h].slice(0, 5));
      lastSummary.current = s;
      setSummary(s);
      setLoaded(true);
    });
  }, [conversationId, refreshKey, memoryType]);

  // which names exist as graph nodes (so "Show in graph" only appears where it can work), whichever tab is open
  useEffect(() => {
    memoryStore.setGraphKeys(graph.nodes.map((n) => norm(n.label || n.id)));
  }, [graph]);

  // hovering a name in the chat, a row or a node lights up the other two
  const hovered = useMemoryStore((s) => s.hoveredKey);
  useEffect(() => {
    document.querySelectorAll(".ent-ref").forEach((el) => el.toggleAttribute("data-hot", !!hovered && el.dataset.ent === hovered));
  }, [hovered]);

  // sliding underline: a 1px bar moved with translateX and stretched with scaleX
  const scrollRef = useRef(null);
  useEdgeFade(scrollRef, [conversationId]);
  useStuck(scrollRef, ".ent-group > .mem-label", [tab, entities, conversationId, openN]);
  const barRef = useRef(null);
  const listRef = useRef(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector(`[data-tab="${tab}"]`);
    if (!el || !barRef.current) return;
    const apply = () => {
      const r = el.getBoundingClientRect();
      const l = list.getBoundingClientRect();
      barRef.current.style.setProperty("--ux", `${r.left - l.left + list.scrollLeft}px`);
      barRef.current.style.setProperty("--uw", String(r.width));
      barRef.current.dataset.ready = "true";
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(list);
    return () => ro.disconnect();
  }, [tab, tabs.length, loaded, entities.length, graph.links.length]);

  const onTabKey = (e) => {
    const i = tabs.indexOf(tab);
    const next = e.key === "ArrowRight" ? tabs[(i + 1) % tabs.length] : e.key === "ArrowLeft" ? tabs[(i - 1 + tabs.length) % tabs.length] : e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length - 1] : null;
    if (!next) return;
    e.preventDefault();
    go(next);
    listRef.current?.querySelector(`[data-tab="${next}"]`)?.focus();
  };

  const showSkel = useDelayed(!loaded, 150);
  const LABEL = { entities: "Entities", graph: "Graph", summary: "Summary", buffer: "Buffer" };
  const COUNT = { entities: entities.length, graph: graph.links.length };
  const cur = MEMORY_TYPES.find((m) => m.id === memoryType) || MEMORY_TYPES[0];

  let body;
  if (!loaded) body = showSkel ? (tab === "graph" ? <GraphTab graph={graph} entities={entities} loaded={false} memoryType={memoryType} visible={visible} /> : <ListSkeleton />) : null;
  else if (tab === "entities") body = <EntitiesTab entities={entities} loaded memoryType={memoryType} />;
  else if (tab === "graph") body = <GraphTab graph={graph} entities={entities} loaded memoryType={memoryType} visible={visible} />;
  else if (tab === "summary") body = <SummaryTab summary={summary} loaded memoryType={memoryType} history={history} />;
  else body = <BufferView buffer={buffer} loaded />;

  return (
    <div className="memory mp">
      <header className="mp-head">
        <h2 className="mp-title">Memory</h2>
        <Menu
          variant="listbox"
          label="Memory type"
          align="end"
          footer={MEMORY_NOTE}
          items={memoryItems(memoryType, onMemoryType)}
          trigger={(p) => (
            <button {...p} type="button" className="ui-mem-chip" disabled={memoryBusy} aria-label={`Memory type: ${cur.label}. Change`}>
              <Icon name={cur.icon} />
              {cur.label}
              <Icon name="chevronDown" />
            </button>
          )}
        />
        <IconButton className="mem-close panel-close" label="Close memory" size="sm" onClick={onClose}>
          <Icon name="close" />
        </IconButton>
      </header>

      <div className="mp-tabs" role="tablist" aria-label="Memory views" ref={listRef} onKeyDown={onTabKey}>
        {tabs.map((t) => {
          const dimmed = t !== "buffer" ? USED_BY[memoryType] !== t : false;
          const btn = (
            <button key={t} type="button" role="tab" id={`mp-tab-${t}`} aria-selected={tab === t} aria-controls="mp-body" tabIndex={tab === t ? 0 : -1} data-tab={t} data-dim={dimmed || undefined} className="ui-mp-tab" onClick={() => go(t)}>
              {LABEL[t]}
              {COUNT[t] !== undefined && loaded && <span className="mp-count">{COUNT[t]}</span>}
            </button>
          );
          return dimmed ? (
            <Tooltip key={t} content={`Not used by ${typeLabel} memory`} side="bottom">
              {btn}
            </Tooltip>
          ) : (
            btn
          );
        })}
        <span className="mp-bar" ref={barRef} aria-hidden="true" />
      </div>

      <div className="mp-scroll" ref={scrollRef}>
        <div id="mp-body" role="tabpanel" aria-labelledby={`mp-tab-${tab}`} key={`${tab}-${conversationId}-${openN}`} className="mp-body" data-dir={dir} data-graph={tab === "graph" || undefined}>
          {body}
        </div>
      </div>
    </div>
  );
}
