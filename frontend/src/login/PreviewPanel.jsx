import { useEffect, useRef, useState } from "react";
import { LogoMark } from "../brand/Logo.jsx";
import { AiAvatar, Chip } from "../ui";
import { useReducedMotion } from "./hooks.js";
import Constellation, { ENTITIES } from "./Constellation.jsx";

// A live, looping preview of the real chat screen (not an image). Decorative only.
// Everything on screen is a pure function of one clock `t` (ms), so it can pause, loop and show a
// static final frame. The clock only advances while the tab is visible.
// The chips in the card and the labelled nodes of the constellation behind it are the same 4 entities,
// and they appear together, so the two counts are always equal ("You" is the hub, not an entity).

const USER_TEXT = "Planning a Goa trip with Priya in March. Keep track of it for me.";
const AI_WORDS = "Lovely. I'll remember Priya and your Goa trip in March, so we can pick up the plan whenever you like.".split(" ");

const T = {
  type: { start: 500, perChar: 28 },
  ai: { start: 2900, perWord: 105 },
  chips: [5400, 5700, 6000, 6300], // one per entity, one by one
  fadeOut: 13000,
  loop: 14000,
};
const FINAL_T = 10000; // the static frame used under reduced motion

function frameAt(t) {
  const chars = Math.max(0, Math.min(USER_TEXT.length, Math.floor((t - T.type.start) / T.type.perChar)));
  const words = Math.max(0, Math.min(AI_WORDS.length, Math.floor((t - T.ai.start) / T.ai.perWord)));
  return {
    chars,
    words,
    chips: T.chips.filter((c) => t >= c).length,
    fading: t >= T.fadeOut,
    typing: t >= T.type.start && chars < USER_TEXT.length,
  };
}
const sig = (f) => `${f.chars}|${f.words}|${f.chips}|${f.fading}`;

// Gentle tilt towards the pointer (max 4deg). Off for reduced motion and for touch.
function useTilt(ref, enabled) {
  useEffect(() => {
    const el = ref.current;
    const host = el?.closest(".login__preview");
    if (!el || !host || !enabled || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let raf = 0;
    const move = (e) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = host.getBoundingClientRect();
        const nx = (e.clientX - r.left) / r.width - 0.5;
        const ny = (e.clientY - r.top) / r.height - 0.5;
        el.style.setProperty("--ry", `${(nx * 8).toFixed(2)}deg`);
        el.style.setProperty("--rx", `${(-ny * 8).toFixed(2)}deg`);
      });
    };
    const leave = () => { cancelAnimationFrame(raf); el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg"); };
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerleave", leave);
    return () => { cancelAnimationFrame(raf); host.removeEventListener("pointermove", move); host.removeEventListener("pointerleave", leave); };
  }, [ref, enabled]);
}

export default function PreviewPanel() {
  const reduced = useReducedMotion();
  const [frame, setFrame] = useState(() => frameAt(0));
  const [run, setRun] = useState(0); // bumps on every loop so the DOM restarts clean
  const tilt = useRef(null);
  useTilt(tilt, !reduced);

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

  return (
    <>
      <Constellation entities={frame.chips} hub={frame.chars > 0} reduced={reduced} fading={frame.fading} />
      <div className="pv" aria-hidden="true" inert="" data-static={reduced || undefined}>
        <p className="pv__live"><span className="pv__livedot" />Live preview</p>
        <div className="pv__tilt" ref={tilt}>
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
                {ENTITIES.map((n, i) => (
                  <span key={n.id} className="pv__chipslot" data-show={frame.chips > i}>
                    <Chip entity={n.kind}>{n.label} <span className="pv__ctype">{n.kind}</span></Chip>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
