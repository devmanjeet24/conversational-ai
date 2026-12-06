import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import ForceGraph2D from "react-force-graph-2d";
import { nodeRadius, bucketIndex } from "./helpers.js";

const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const DIM = 0.25; // how visible non-neighbours stay while something is selected
const DOUBLE_MS = 320;

// The canvas. Colours are read from CSS variables on every frame (so a theme change just works), nodes keep their positions
// between data updates, and everything that animates (grow-in, pulse ring, dim) is driven by timestamps.
const GraphCanvas = forwardRef(function GraphCanvas(
  { store, nodes, links, width, height, selectedId, hoverKey, reduced, paused, theme, onSelect, onHover, onDouble, onBackground },
  ref
) {
  const fg = useRef(null);
  const colors = useRef(null);
  const dim = useRef({ from: 0, to: 0, t0: 0, now: 0 });
  const lastClick = useRef({ id: null, t: 0 });
  const touched = useRef(false);
  const [live, setLive] = useState(false);
  const liveTimer = useRef(0);
  const hoverNode = useRef(null);

  // The canvas only redraws while the engine runs, so anything else that moves keeps it awake for a moment
  const wake = useCallback((ms = 700) => {
    setLive(true);
    clearTimeout(liveTimer.current);
    liveTimer.current = setTimeout(() => setLive(false), ms);
  }, []);
  useEffect(() => () => clearTimeout(liveTimer.current), []);

  const adj = useMemo(() => {
    const m = new Map();
    for (const l of links) {
      if (!m.has(l.source)) m.set(l.source, new Set());
      if (!m.has(l.target)) m.set(l.target, new Set());
      m.get(l.source).add(l.target);
      m.get(l.target).add(l.source);
    }
    return m;
  }, [links]);
  const adjRef = useRef(adj);
  adjRef.current = adj;

  // Only a real change in the nodes or links gives the engine new data (a refetch with the same content must not move anything)
  const sig = useMemo(() => `${nodes.map((n) => `${n.id}|${n.type}|${n.degree}|${n.label}`).join(";")}#${links.map((l) => `${l.source}>${l.label}>${l.target}`).join(";")}`, [nodes, links]);
  const data = useMemo(() => {
    const now = performance.now();
    const keep = new Set(nodes.map((n) => n.id));
    const out = nodes.map((n) => {
      let o = store.current.objs.get(n.id);
      if (!o) {
        o = { id: n.id };
        if (!store.current.first) {
          // A new node starts next to one it is linked to and grows in
          const nb = [...(adj.get(n.id) || [])].map((id) => store.current.objs.get(id)).find((x) => x && Number.isFinite(x.x));
          if (nb) {
            o.x = nb.x + (Math.random() - 0.5) * 24;
            o.y = nb.y + (Math.random() - 0.5) * 24;
          }
          if (!reduced) o.born = now;
        }
        store.current.objs.set(n.id, o);
      }
      Object.assign(o, { label: n.label, key: n.key, type: n.type, bucket: n.bucket, description: n.description, degree: n.degree });
      return o;
    });
    for (const id of [...store.current.objs.keys()]) if (!keep.has(id)) store.current.objs.delete(id);
    if (nodes.length) store.current.first = false;
    return { nodes: out, links: links.map((l) => ({ source: l.source, target: l.target, label: l.label })) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, reduced]);

  // dim: selecting something fades the rest to 25% over 160ms
  useEffect(() => {
    const d = dim.current;
    d.from = d.now;
    d.to = selectedId ? 1 : 0;
    d.t0 = performance.now();
    wake(300);
  }, [selectedId, wake]);
  useEffect(() => wake(400), [hoverKey, theme, data, wake]);

  const setup = useCallback(
    (g) => {
      fg.current = g;
      if (!g) return;
      g.d3Force("charge")?.strength(-90);
      g.d3Force("link")?.distance(56);
    },
    []
  );

  // Pause the simulation and the drawing while the tab or panel is hidden
  useEffect(() => {
    const g = fg.current;
    if (!g) return;
    if (paused) g.pauseAnimation?.();
    else g.resumeAnimation?.();
  }, [paused, data]);

  const fit = useCallback((ms = 400, pad = 36, filter) => fg.current?.zoomToFit(ms, pad, filter), []);
  useImperativeHandle(
    ref,
    () => ({
      fit: () => fit(),
      zoomBy: (k) => fg.current && fg.current.zoom(fg.current.zoom() * k, 200),
      focusNode: (id, k = 2.4) => {
        const o = store.current.objs.get(id);
        if (!o || !fg.current) return;
        fg.current.centerAt(o.x, o.y, 500);
        fg.current.zoom(k, 500);
      },
      neighbourhood: (id) => {
        const ids = new Set([id, ...(adjRef.current.get(id) || [])]);
        fit(500, 70, (n) => ids.has(n.id));
      },
    }),
    [fit]
  );

  // Fit once the first layout has settled (and again if the number of nodes changes) unless the reader has already moved the view
  const count = nodes.length;
  useEffect(() => {
    touched.current = false;
  }, [count]);
  useEffect(() => {
    const id = setTimeout(() => !touched.current && fit(reduced ? 0 : 300), reduced ? 80 : 900);
    return () => clearTimeout(id);
  }, [count, width, height, reduced, fit]);

  const emphasised = (id) => {
    if (!selectedId) return true;
    return id === selectedId || adjRef.current.get(selectedId)?.has(id);
  };
  const dimNow = () => {
    const d = dim.current;
    const t = reduced ? 1 : clamp01((performance.now() - d.t0) / 160);
    d.now = d.from + (d.to - d.from) * t;
    return d.now;
  };

  const onFramePre = () => {
    colors.current = {
      bg: cssVar("--bg"),
      text: cssVar("--text"),
      muted: cssVar("--muted"),
      edge: cssVar("--border-strong"),
      ent: [1, 2, 3, 4, 5].map((i) => cssVar(`--ent-${i}`)),
      font: cssVar("--font-ui") || "system-ui, sans-serif",
    };
    dimNow();
  };

  const halo = (ctx, text, x, y, size, scale, strong) => {
    const c = colors.current;
    ctx.font = `500 ${size / scale}px ${c.font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3 / scale;
    ctx.strokeStyle = c.bg;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = strong ? c.text : c.muted;
    ctx.fillText(text, x, y);
  };

  const paintNode = (node, ctx, scale) => {
    const c = colors.current;
    if (!c || !Number.isFinite(node.x)) return;
    const now = performance.now();
    let grow = 1;
    let ring = 0;
    if (node.born) {
      const t = (now - node.born) / 400;
      grow = t >= 1 ? 1 : easeOut(clamp01(t));
      const p = (now - node.born - 400) / 600;
      ring = p > 0 && p < 1 ? p : 0;
      if (now - node.born > 1100) node.born = 0;
    }
    const base = nodeRadius(node.degree);
    const r = base * grow;
    const dimmed = !emphasised(node.id);
    const alpha = 1 - (1 - DIM) * dim.current.now * (dimmed ? 1 : 0);
    const fill = c.ent[Math.max(0, bucketIndex(node.type) - 1)];
    const isHot = node.id === selectedId || node.key === hoverKey || hoverNode.current === node.id;

    ctx.globalAlpha = alpha;
    if (ring) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, base + ring * 12, 0, 2 * Math.PI);
      ctx.strokeStyle = fill;
      ctx.lineWidth = 1.5 / scale;
      ctx.globalAlpha = alpha * (1 - ring) * 0.7;
      ctx.stroke();
      ctx.globalAlpha = alpha;
    }
    ctx.beginPath();
    ctx.arc(node.x, node.y, r, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1.5 / scale; // the ring in the background colour keeps overlapping nodes readable
    ctx.strokeStyle = c.bg;
    ctx.stroke();
    if (isHot) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, r + 2.5 / scale + 1, 0, 2 * Math.PI);
      ctx.lineWidth = 1.5 / scale;
      ctx.strokeStyle = c.text;
      ctx.stroke();
    }
    const neighbour = selectedId && adjRef.current.get(selectedId)?.has(node.id);
    if (isHot || neighbour || scale > 1.4) halo(ctx, node.label, node.x, node.y + r + 3 / scale, 11, scale, isHot || node.id === selectedId);
    ctx.globalAlpha = 1;
  };

  const paintLink = (link, ctx, scale) => {
    const c = colors.current;
    const s = link.source;
    const t = link.target;
    if (!c || typeof s !== "object" || typeof t !== "object" || !Number.isFinite(s.x) || !Number.isFinite(t.x)) return;
    const dx = t.x - s.x;
    const dy = t.y - s.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return;
    const ux = dx / dist;
    const uy = dy / dist;
    const rs = nodeRadius(s.degree);
    const rt = nodeRadius(t.degree);
    const x1 = s.x + ux * rs;
    const y1 = s.y + uy * rs;
    const x2 = t.x - ux * (rt + 1 / scale);
    const y2 = t.y - uy * (rt + 1 / scale);
    const touchesSel = selectedId && (s.id === selectedId || t.id === selectedId);
    const dimmed = selectedId && !touchesSel;
    ctx.globalAlpha = (touchesSel ? 0.9 : 0.45) * (1 - (1 - DIM) * dim.current.now * (dimmed ? 1 : 0));
    ctx.strokeStyle = c.edge;
    ctx.fillStyle = c.edge;
    ctx.lineWidth = 1 / scale;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    const a = 6 / scale; // arrowhead, 6px on screen
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - ux * a - uy * a * 0.5, y2 - uy * a + ux * a * 0.5);
    ctx.lineTo(x2 - ux * a + uy * a * 0.5, y2 - uy * a - ux * a * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    // the relation is named only next to the node being looked at
    const hot = touchesSel || (hoverNode.current && (s.id === hoverNode.current || t.id === hoverNode.current)) || s.key === hoverKey || t.key === hoverKey;
    if (hot && link.label) halo(ctx, link.label, (s.x + t.x) / 2, (s.y + t.y) / 2 - 5 / scale, 10, scale, false);
  };

  const handleClick = (node) => {
    touched.current = true;
    const now = performance.now();
    if (lastClick.current.id === node.id && now - lastClick.current.t < DOUBLE_MS) {
      lastClick.current = { id: null, t: 0 };
      onDouble(node.id);
    } else {
      lastClick.current = { id: node.id, t: now };
      onSelect(node.id);
    }
  };

  return (
    <ForceGraph2D
      ref={setup}
      width={width}
      height={height}
      graphData={data}
      backgroundColor="rgba(0,0,0,0)"
      nodeId="id"
      nodeRelSize={4}
      nodeLabel={() => ""}
      nodeCanvasObjectMode={() => "replace"}
      nodeCanvasObject={paintNode}
      nodePointerAreaPaint={(node, color, ctx) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(node.x, node.y, nodeRadius(node.degree) + 3, 0, 2 * Math.PI);
        ctx.fill();
      }}
      linkCanvasObjectMode={() => "replace"}
      linkCanvasObject={paintLink}
      linkPointerAreaPaint={() => {}}
      onRenderFramePre={onFramePre}
      autoPauseRedraw={!live}
      warmupTicks={reduced ? 300 : 60}
      cooldownTime={reduced ? 0 : 1500}
      cooldownTicks={reduced ? 0 : Infinity}
      onNodeClick={handleClick}
      onNodeHover={(n) => {
        hoverNode.current = n ? n.id : null;
        onHover(n ? n.key : null);
        wake(300);
      }}
      onBackgroundClick={() => {
        touched.current = true;
        onBackground();
      }}
      onNodeDrag={() => (touched.current = true)}
      minZoom={0.3}
      maxZoom={8}
    />
  );
});

export default GraphCanvas;
