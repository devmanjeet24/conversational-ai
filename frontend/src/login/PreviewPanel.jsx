import { useEffect, useRef, useState } from "react";
import { LogoMark } from "../brand/Logo.jsx";
import { AiAvatar, Chip, Icon } from "../ui";
import { useReducedMotion } from "./hooks.js";

// A live, looping HTML/CSS recreation of the real chat screen (not an image). Decorative only.
// Everything on screen is a pure function of one clock `t` (ms), so it can pause, loop and show a
// static final frame. The clock only advances while the tab is visible.

const USER_TEXT = "Planning a Goa trip with Priya in March. Keep track of it for me.";
const AI_WORDS = "Lovely. I'll remember Priya and your Goa trip in March, so we can pick up the plan whenever you like.".split(" ");

const T = {
  type: { start: 500, perChar: 28 },
  ai: { start: 2900, perWord: 105 },
  chips: [5400, 5750],
  nodes: 6100,
  edge: { start: 6500, step: 520 }, // each edge draws over 600ms (CSS), staggered by `step`
  fadeOut: 13000,
  loop: 14000,
};
const FINAL_T = 9500; // the static frame used under reduced motion

// 5 nodes, 5 edges. Types map to the entity colours (--ent-1..5).
const NODES = [
  { id: "you", label: "You", type: 1, x: 40, y: 78 },
  { id: "priya", label: "Priya", type: 1, x: 130, y: 26 },
  { id: "goa", label: "Goa trip", type: 5, x: 250, y: 84, dy: 20 },
  { id: "march", label: "March", type: 4, x: 380, y: 30 },
  { id: "calangute", label: "Calangute", type: 2, x: 400, y: 112 },
];
const EDGES = [["you", "priya"], ["you", "goa"], ["priya", "goa"], ["goa", "march"], ["goa", "calangute"]];
const at = (id) => NODES.find((n) => n.id === id);

function frameAt(t) {
  const chars = Math.max(0, Math.min(USER_TEXT.length, Math.floor((t - T.type.start) / T.type.perChar)));
  const words = Math.max(0, Math.min(AI_WORDS.length, Math.floor((t - T.ai.start) / T.ai.perWord)));
  return {
    chars,
    words,
    chips: T.chips.filter((c) => t >= c).length,
    nodes: t >= T.nodes,
    edges: EDGES.filter((_, i) => t >= T.edge.start + i * T.edge.step).length,
    fading: t >= T.fadeOut,
    typing: t >= T.type.start && chars < USER_TEXT.length,
  };
}
const sig = (f) => `${f.chars}|${f.words}|${f.chips}|${f.nodes}|${f.edges}|${f.fading}`;

export default function PreviewPanel() {
  const reduced = useReducedMotion();
  const [frame, setFrame] = useState(() => frameAt(0));
  const [run, setRun] = useState(0); // bumps on every loop so the DOM restarts clean

  useEffect(() => {
    if (reduced) {
      setFrame(frameAt(FINAL_T));
      return;
    }
    let t = 0;
    let last = performance.now();
    let lastSig = "";
    setFrame(frameAt(0));
    const id = setInterval(() => {
      const now = performance.now();
      if (!document.hidden) t += Math.min(now - last, 100); // paused while the tab is hidden
      last = now;
      if (t >= T.loop) {
        t = 0;
        lastSig = "";
        setRun((r) => r + 1);
      }
      const f = frameAt(t);
      const s = sig(f);
      if (s !== lastSig) {
        lastSig = s;
        setFrame(f);
      }
    }, 40);
    return () => clearInterval(id);
  }, [reduced]);

  const userShown = USER_TEXT.slice(0, frame.chars);
  const aiShown = AI_WORDS.slice(0, frame.words).join(" ");
  const chipsShown = (i) => frame.chips > i;

  return (
    <div className="pv" aria-hidden="true" inert="" data-static={reduced || undefined}>
      <div className="pv__window" key={run} data-fading={frame.fading || undefined}>
        <div className="pv__bar">
          <LogoMark size={16} />
          <span className="pv__title">Goa trip with Priya</span>
          <span className="pv__tag mono">entity memory</span>
        </div>

        <div className="pv__chat">
          <div className="pv__msg pv__msg--user" data-show={frame.chars > 0}>
            <span className="pv__who">You</span>
            <div className="pv__bubble">
              {userShown}
              {frame.typing && <span className="pv__caret" />}
            </div>
          </div>

          <div className="pv__msg pv__msg--ai" data-show={frame.words > 0}>
            <span className="pv__who">
              <AiAvatar name="General Assistant" size={16} /> General Assistant
            </span>
            <div className="pv__bubble">{aiShown}</div>
          </div>
        </div>

        <div className="pv__memory">
          <div className="pv__memhead">
            <span className="label">Memory</span>
            <span className="pv__count mono tnum">{frame.chips} entities</span>
          </div>
          <div className="pv__chips">
            <span className="pv__chipslot" data-show={chipsShown(0)}>
              <Chip entity="person">Priya <span className="pv__ctype">person</span></Chip>
            </span>
            <span className="pv__chipslot" data-show={chipsShown(1)}>
              <Chip entity="event">Goa trip <span className="pv__ctype">event</span></Chip>
            </span>
          </div>

          <svg className="pv__graph" viewBox="0 0 460 150" role="presentation" data-nodes={frame.nodes}>
            {EDGES.map(([a, b], i) => {
              const A = at(a);
              const B = at(b);
              return (
                <line
                  key={a + b}
                  className="pv__edge"
                  x1={A.x}
                  y1={A.y}
                  x2={B.x}
                  y2={B.y}
                  pathLength="1"
                  data-drawn={frame.edges > i}
                />
              );
            })}
            {NODES.map((n, i) => (
              <g key={n.id} className="pv__node" data-type={n.type} data-show={frame.nodes} style={{ "--i": i }}>
                <circle cx={n.x} cy={n.y} r="5" />
                <text x={n.x} y={n.y + (n.dy ?? -11)} textAnchor="middle">{n.label}</text>
              </g>
            ))}
          </svg>
        </div>

        <div className="pv__composer">
          <span className="pv__input">Type a message…</span>
          <span className="pv__send"><Icon name="send" size="dense" /></span>
        </div>
      </div>
    </div>
  );
}
