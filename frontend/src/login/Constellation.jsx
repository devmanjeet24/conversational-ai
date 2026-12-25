import { useEffect, useRef } from "react";

// The memory graph as a quiet constellation behind the preview card. One <canvas>, one rAF loop.
// - Labelled nodes are the real entities (they appear together with the chips in the card). "You" is the hub.
// - The small unlabelled dots and faint lines are decoration only.
// - Nodes float a few pixels, a new node pulses once, edges draw in. The loop stops while the tab is hidden.
// - Reduced motion: one static frame with everything in place.

const DRAW_MS = 600; // an edge draws over this long
const FADE_MS = 420; // a node fades in over this long
const PULSE_MS = 900;
const FLOAT = 6; // px

// Positions are fractions of the panel. The card sits in the middle, so the entities live around it.
const HUB = { id: "you", label: "You", ent: 1, x: 0.1, y: 0.56 };
export const ENTITIES = [
  { id: "priya", label: "Priya", kind: "person", ent: 1, x: 0.42, y: 0.075 },
  { id: "goa", label: "Goa trip", kind: "event", ent: 5, x: 0.9, y: 0.5 },
  { id: "march", label: "March", kind: "concept", ent: 4, x: 0.78, y: 0.09 },
  { id: "calangute", label: "Calangute", kind: "place", ent: 2, x: 0.72, y: 0.92 },
];
const NODES = [HUB, ...ENTITIES];
const EDGES = [["you", "priya"], ["you", "goa"], ["priya", "goa"], ["goa", "march"], ["goa", "calangute"]];

// A fixed sprinkle of small dots (seeded, so every visit looks the same)
const STARS = (() => {
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 34 }, () => ({ x: rnd(), y: rnd(), r: 0.8 + rnd() * 1.2, ph: rnd() * 6.28, sp: 0.4 + rnd() * 0.6 }));
})();

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ease = (t) => 1 - Math.pow(1 - t, 3);

function readColors(el) {
  const cs = getComputedStyle(el);
  const v = (n) => cs.getPropertyValue(n).trim();
  return { ent: [null, v("--ent-1"), v("--ent-2"), v("--ent-3"), v("--ent-4"), v("--ent-5")], line: v("--control-border"), text: v("--text-2"), star: v("--muted"), font: v("--font-mono") || "monospace" };
}

// entities: how many entity nodes are visible (0..4). hub: the "You" node is visible.
export default function Constellation({ entities, hub, reduced, fading }) {
  const canvas = useRef(null);
  const born = useRef({}); // id -> time it appeared (ms, performance.now)
  const paint = useRef(null); // the current draw function, so a prop change can repaint at once

  // Remember when each node appeared (so it can fade in, pulse and draw its edges)
  useEffect(() => {
    const now = reduced ? -1e9 : performance.now();
    const want = new Set([...(hub ? ["you"] : []), ...ENTITIES.slice(0, entities).map((n) => n.id)]);
    for (const id of Object.keys(born.current)) if (!want.has(id)) delete born.current[id];
    for (const id of want) if (born.current[id] === undefined) born.current[id] = now;
    const c = canvas.current;
    if (c) {
      c.dataset.nodes = String(entities);
      c.dataset.hub = hub ? "true" : "false";
      c.dataset.labels = ENTITIES.slice(0, entities).map((n) => n.label).join(",");
    }
    paint.current?.(performance.now());
  }, [entities, hub, reduced]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el.getContext("2d");
    let w = 0, h = 0, raf = 0, colors = readColors(el), drawnEdges = -1;
    const resize = () => {
      const r = el.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = r.width; h = r.height;
      el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(performance.now());
    };
    const place = (n, t, still) => {
      const k = NODES.indexOf(n) + 1;
      const ox = still ? 0 : Math.sin(t / 1000 / (6 + k * 1.3) + k * 2) * FLOAT;
      const oy = still ? 0 : Math.cos(t / 1000 / (7 + k * 1.1) + k * 3) * FLOAT;
      return { x: n.x * w + ox, y: n.y * h + oy };
    };
    function draw(t) {
      const still = reduced;
      ctx.clearRect(0, 0, w, h);
      // decoration: faint links between near dots, then the dots
      ctx.lineWidth = 1;
      for (let i = 0; i < STARS.length; i++) for (let j = i + 1; j < STARS.length; j++) {
        const a = STARS[i], b = STARS[j];
        const d = Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
        if (d < 140) { ctx.globalAlpha = (1 - d / 140) * 0.1; ctx.strokeStyle = colors.line; ctx.beginPath(); ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w, b.y * h); ctx.stroke(); }
      }
      ctx.fillStyle = colors.star;
      for (const s of STARS) {
        ctx.globalAlpha = still ? 0.35 : 0.2 + 0.2 * (0.5 + 0.5 * Math.sin(t / 1000 * s.sp + s.ph));
        ctx.beginPath(); ctx.arc(s.x * w, s.y * h, s.r, 0, 6.283); ctx.fill();
      }
      // real edges: draw from the older node towards the newer one, once both exist
      const pos = {};
      for (const n of NODES) pos[n.id] = place(n, t, still);
      let full = 0;
      for (const [a, b] of EDGES) {
        const ta = born.current[a], tb = born.current[b];
        if (ta === undefined || tb === undefined) continue;
        const p = still ? 1 : ease(clamp01((t - Math.max(ta, tb) - FADE_MS * 0.5) / DRAW_MS));
        if (p >= 1) full++;
        if (p <= 0) continue;
        const A = pos[a], B = pos[b];
        ctx.globalAlpha = 0.6; ctx.strokeStyle = colors.line; ctx.lineWidth = 1.25;
        ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(A.x + (B.x - A.x) * p, A.y + (B.y - A.y) * p); ctx.stroke();
      }
      if (full !== drawnEdges) { drawnEdges = full; el.dataset.edges = String(full); }
      // nodes + labels + one pulse
      ctx.font = `12px ${colors.font}`; ctx.textAlign = "center";
      for (const n of NODES) {
        const tb = born.current[n.id];
        if (tb === undefined) continue;
        const a = still ? 1 : ease(clamp01((t - tb) / FADE_MS));
        const { x, y } = pos[n.id];
        const col = colors.ent[n.ent];
        const pulse = still ? 1 : (t - tb) / PULSE_MS;
        if (pulse >= 0 && pulse < 1) { ctx.globalAlpha = 0.5 * (1 - pulse); ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 5 + 24 * ease(pulse), 0, 6.283); ctx.stroke(); }
        ctx.globalAlpha = a; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, n.id === "you" ? 6 : 5, 0, 6.283); ctx.fill();
        ctx.fillStyle = colors.text; ctx.fillText(n.label, x, y + (n.y > 0.7 ? -14 : 20));
      }
      ctx.globalAlpha = 1;
    }
    const loop = (t) => {
      if (!document.hidden) draw(t);
      raf = requestAnimationFrame(loop);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    // theme / accent changes: re-read the colours
    const mo = new MutationObserver(() => { colors = readColors(el); draw(performance.now()); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-accent", "style", "class"] });
    resize();
    paint.current = draw;
    if (!reduced) raf = requestAnimationFrame(loop); // reduced motion: no loop, one static frame (repainted when the props change)
    return () => { cancelAnimationFrame(raf); paint.current = null; ro.disconnect(); mo.disconnect(); };
  }, [reduced]);

  return <canvas ref={canvas} className="login__constellation" data-fading={fading || undefined} aria-hidden="true" />;
}
