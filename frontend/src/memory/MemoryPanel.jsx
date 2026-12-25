import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api";
import { Icon, IconButton, Menu } from "../ui";
import { EntityRowsSkeleton, GraphSkeleton, SummarySkeleton } from "../shell/Skeleton.jsx";
import { MEMORY_NOTE, MEMORY_TYPES, memoryItems } from "../memoryTypes.js";
import { memoryStore, useMemoryStore } from "./store.js";
import { norm } from "./helpers.js";
import { useSkeleton } from "../hooks.js";
import { useEdgeFade, useStuck } from "../scroll.js";
import EntitiesTab from "./EntitiesTab.jsx";
import SummaryTab from "./SummaryTab.jsx";
import BufferView from "./BufferView.jsx";
import GraphTab from "./GraphTab.jsx";
import AboutTab from "./AboutTab.jsx";
import { useToast } from "../toast/ToastProvider.jsx";

const TAB_ORDER = ["entities", "graph", "summary", "buffer", "about"];
// Which tab each memory type actually fills
const USED_BY = { entity: ["entities"], kg: ["graph"], summary: ["summary"], buffer: ["buffer"], hybrid: ["entities", "graph", "summary"] };

// The right-hand Memory panel: Entities / Graph / Summary (and the Buffer window for Buffer memory).
export default function MemoryPanel({ conversationId, refreshKey, memoryType, onMemoryType, memoryBusy, onClose, visible = true }) {
  const typeLabel = (MEMORY_TYPES.find((m) => m.id === memoryType) || MEMORY_TYPES[0]).label;
  const tabs = memoryType === "buffer" ? TAB_ORDER : TAB_ORDER.filter((t) => t !== "buffer");
  const home = (USED_BY[memoryType] || ["entities"])[0];

  const [tab, setTab] = useState(home);
  const [dir, setDir] = useState(0);
  const [entities, setEntities] = useState([]);
  const [graph, setGraph] = useState({ nodes: [], links: [] });
  const [summary, setSummary] = useState(null);
  const [buffer, setBuffer] = useState(null);
  const [about, setAbout] = useState(undefined); // "About you": undefined = still loading, null = could not be loaded, else { facts, max_active, prompt_max_facts }
  const { toast } = useToast();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false); // every memory request failed: say so instead of showing an empty panel
  const [retryN, setRetryN] = useState(0);
  const [history, setHistory] = useState([]); // earlier summary texts seen while this chat was open
  const [openN, setOpenN] = useState(0);
  const [hint, setHint] = useState(null); // { tab, x }: the 'Not used by ...' tooltip for a dimmed tab (rendered outside the tablist)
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
    setTab((USED_BY[memoryType] || ["entities"])[0]);
  }, [conversationId, memoryType]);

  // a different chat: forget everything about the last one
  useEffect(() => {
    memoryStore.reset();
    setLoaded(false);
    setFailed(false);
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
    let bad = 0;
    const soft = (p, fallback) => p.catch(() => { bad += 1; return fallback; });
    Promise.all([
      soft(api.entities(conversationId), []),
      soft(api.graph(conversationId), { nodes: [], links: [] }),
      soft(api.summary(conversationId), null),
      wantBuffer ? soft(api.buffer(conversationId), null) : Promise.resolve(null),
    ]).then(([e, g, s, b]) => {
      if (seq !== loadSeq.current) return;
      setFailed(bad >= (wantBuffer ? 4 : 3));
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
  }, [conversationId, refreshKey, memoryType, retryN]);

  // "About you" belongs to the person, not to the chat, so it loads on its own: a slow answer from it never holds up the chat's memory
  useEffect(() => {
    let live = true;
    api.aboutYou().then((a) => live && setAbout(a)).catch(() => live && setAbout((cur) => (cur === undefined ? null : cur))); // keep what was shown if a refresh fails
    return () => { live = false; };
  }, [conversationId, refreshKey]);

  // back online: try again by itself
  useEffect(() => {
    if (!failed) return undefined;
    const on = () => { setLoaded(false); setFailed(false); setRetryN((n) => n + 1); };
    window.addEventListener("online", on);
    return () => window.removeEventListener("online", on);
  }, [failed]);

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

  // Forget one fact (or all): it leaves the list at once and comes back if the server says no
  const forget = async (id) => {
    const before = about;
    setAbout((a) => a && { ...a, facts: a.facts.filter((f) => f.id !== id) });
    try {
      await api.forgetAboutYouFact(id);
    } catch (e) {
      setAbout(before);
      toast.error("Could not forget that", { description: e.message });
    }
  };
  const forgetAll = async () => {
    const before = about;
    setAbout((a) => a && { ...a, facts: [] });
    try {
      await api.forgetAllAboutYou();
      toast.success("Forgot everything about you");
    } catch (e) {
      setAbout(before);
      toast.error("Could not forget everything", { description: e.message });
    }
  };

  const showSkel = useSkeleton(!loaded);
  const LABEL = { entities: "Entities", graph: "Graph", summary: "Summary", buffer: "Buffer", about: "About you" };
  const COUNT = { entities: entities.length, graph: graph.links.length, about: about?.facts.some((f) => f.status === "active") ? about.facts.filter((f) => f.status === "active").length : undefined }; // a count only when there is something to count
  const cur = MEMORY_TYPES.find((m) => m.id === memoryType) || MEMORY_TYPES[0];

  let body;
  if (tab === "about") body = <AboutTab about={about} loaded={about !== undefined} onForget={forget} onForgetAll={forgetAll} />;
  else if (showSkel) body = tab === "graph" ? <GraphSkeleton /> : tab === "entities" ? <EntityRowsSkeleton /> : <SummarySkeleton />;
  else if (!loaded) body = null;
  else if (failed)
    body = (
      <div className="mem-error" role="alert">
        <p>{typeof navigator !== "undefined" && navigator.onLine === false ? "You are offline. Memory will load when you are back." : "Memory could not be loaded."}</p>
        <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => { setLoaded(false); setFailed(false); setRetryN((n) => n + 1); }}>Try again</button>
      </div>
    );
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

      <div className="mp-tabs-wrap">
      <div className="mp-tabs" role="tablist" aria-label="Memory views" ref={listRef} onKeyDown={onTabKey}>
        {tabs.map((t) => {
          const dimmed = t !== "buffer" && t !== "about" ? !(USED_BY[memoryType] || []).includes(t) : false; // "About you" works in every chat type
          const show = (e) => dimmed && setHint({ tab: t, x: e.currentTarget.offsetLeft + e.currentTarget.offsetWidth / 2 });
          return (
            <button
              key={t}
              type="button"
              role="tab"
              id={`mp-tab-${t}`}
              aria-selected={tab === t}
              aria-controls="mp-body"
              aria-describedby={dimmed ? "mp-hint" : undefined}
              tabIndex={tab === t ? 0 : -1}
              data-tab={t}
              data-dim={dimmed || undefined}
              className="ui-mp-tab"
              onClick={() => go(t)}
              onMouseEnter={show}
              onMouseLeave={() => setHint(null)}
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && show(e)}
              onBlur={() => setHint(null)}
            >
              {LABEL[t]}
              {COUNT[t] !== undefined && loaded && <span className="mp-count">{COUNT[t]}</span>}
            </button>
          );
        })}
        <span className="mp-bar" ref={barRef} role="presentation" aria-hidden="true" />
      </div>
      {hint && (
        <span role="tooltip" id="mp-hint" className="ui-tooltip" data-side="bottom" data-open="true" style={{ left: hint.x }}>
          Not used by {typeLabel} memory
        </span>
      )}
      </div>

      <div className="mp-scroll" ref={scrollRef}>
        <div id="mp-body" role="tabpanel" aria-labelledby={`mp-tab-${tab}`} key={`${tab}-${conversationId}-${openN}`} className="mp-body" data-dir={dir} data-graph={tab === "graph" || undefined}>
          {body}
        </div>
      </div>
    </div>
  );
}
