import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../ui";
import { bucketIndex, groupEntities, norm, timeAgo } from "./helpers.js";
import { memoryStore, useMemoryStore } from "./store.js";
import { useNow } from "./hooks.js";

// Search + type filter chips on top, then the entities grouped by type. Rows expand in place (grid-template-rows).
export default function EntitiesTab({ entities, loaded, memoryType }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(null);
  const hiddenTypes = useMemoryStore((s) => s.hiddenTypes);
  const hoveredKey = useMemoryStore((s) => s.hoveredKey);
  const graphKeys = useMemoryStore((s) => s.graphKeys);
  const now = useNow();

  // New or changed entities slide in and flash; removed ones collapse out before they leave the list.
  const seen = useRef(null); // id -> signature, null until the first load (nothing flashes then)
  const lastList = useRef(new Map()); // id -> entity, to keep a copy of what was removed
  const [fresh, setFresh] = useState(() => new Set());
  const [leaving, setLeaving] = useState([]);
  useEffect(() => {
    if (!loaded) return;
    const next = new Map(entities.map((e) => [e.id, `${e.last_updated}|${e.description}`]));
    const prev = seen.current;
    if (prev) {
      const flash = new Set(entities.filter((e) => prev.get(e.id) !== next.get(e.id)).map((e) => e.id));
      const gone = [...prev.keys()].filter((id) => !next.has(id)).map((id) => lastList.current.get(id)).filter(Boolean);
      if (flash.size) {
        setFresh(flash);
        setTimeout(() => setFresh(new Set()), 1500);
      }
      if (gone.length) {
        setLeaving(gone);
        setTimeout(() => setLeaving([]), 280);
      }
    }
    seen.current = next;
    lastList.current = new Map(entities.map((e) => [e.id, e]));
  }, [entities, loaded]);

  const all = useMemo(() => [...entities, ...leaving.filter((l) => !entities.some((e) => e.id === l.id))], [entities, leaving]);
  const types = useMemo(() => [...new Set(entities.map((e) => norm(e.entity_type) || "other"))].sort(), [entities]);
  const q = norm(query);
  const shown = useMemo(
    () => all.filter((e) => !hiddenTypes.has(norm(e.entity_type) || "other") && (!q || norm(e.name).includes(q) || norm(e.description).includes(q))),
    [all, hiddenTypes, q]
  );
  const groups = useMemo(() => groupEntities(shown), [shown]);
  const gone = new Set(leaving.map((l) => l.id));

  if (loaded && entities.length === 0)
    return (
      <p className="mem-empty">
        No entities yet.{memoryType === "entity" || memoryType === "hybrid" ? " Chat about people, places, projects or tools and they will appear here." : " Switch to Entity or Hybrid memory and chat about people, places, projects or tools."}
      </p>
    );

  return (
    <div className="ent-tab">
      <div className="ent-tools mem-stagger" style={{ "--i": 1 }}>
        <label className="ent-search">
          <Icon name="search" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search entities" aria-label="Search entities" className="ui-ent-search" />
        </label>
        <div className="mem-filters" role="group" aria-label="Filter by type">
          {types.map((t) => (
            <button key={t} type="button" className="ui-mem-filter" data-entity={bucketIndex(t)} aria-pressed={!hiddenTypes.has(t)} onClick={() => memoryStore.toggleType(t)}>
              <span className="mem-dot" aria-hidden="true" />
              {t}
            </button>
          ))}
        </div>
      </div>

      {groups.length === 0 ? (
        <p className="mem-empty">
          No entities match.{" "}
          <button type="button" className="ui-mem-link" onClick={() => { setQuery(""); [...hiddenTypes].forEach((t) => memoryStore.toggleType(t)); }}>
            Clear filters
          </button>
        </p>
      ) : (
        <div className="ent-list">
          {groups.map((g, gi) => (
            <section key={g.type} className="ent-group" aria-label={g.type}>
              <h3 className="mem-label">{g.type}</h3>
              {g.items.map((e, i) => {
                const key = norm(e.name);
                const expanded = open === e.id;
                return (
                  <div
                    key={e.id}
                    className={["ent", fresh.has(e.id) && "ent--fresh", "mem-stagger"].filter(Boolean).join(" ")}
                    style={{ "--i": Math.min(2 + gi + i, 8) }}
                    data-entity={bucketIndex(e.entity_type)}
                    data-hover={hoveredKey === key || undefined}
                    data-collapsed={gone.has(e.id) || undefined}
                    onPointerEnter={() => memoryStore.hover(key)}
                    onPointerLeave={() => memoryStore.hover(null)}
                  >
                    <div className="ent__clip">
                      <button type="button" className="ui-ent-head" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : e.id)}>
                        <span className="mem-dot" aria-hidden="true" />
                        <span className="ent__text">
                          <span className="ent__name">{e.name}</span>
                          <span className="ent__desc">{e.description}</span>
                        </span>
                      </button>
                      <div className="ent__more" data-open={expanded}>
                        <div className="ent__more-in">
                          <p className="ent__full">{e.description}</p>
                          <p className="ent__meta">
                            mentioned {e.message_count} {e.message_count === 1 ? "time" : "times"} · updated {timeAgo(e.last_updated, now)}
                            {e.history?.length > 1 ? ` · version ${e.history.length}` : ""}
                          </p>
                          {graphKeys.has(key) && (
                            <button type="button" className="ui-mem-link" onClick={() => memoryStore.showInGraph(e.name)}>
                              Show in graph
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
