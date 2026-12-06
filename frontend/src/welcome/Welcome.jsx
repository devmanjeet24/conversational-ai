import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../ui";
import { timeAgo } from "../memory/helpers.js";
import MemoryArt from "./MemoryArt.jsx";
import { greetingWords, suggestionsFor } from "./helpers.js";

let introPlayed = false; // the entrance plays once per page load; coming back via "New chat" shows the screen as it is

// The empty state: greeting, (the message box sits here, by CSS order), suggestion chips, memory-type cards, recent chats.
// When a chat opens the three blocks fade up and out (200ms) where they were, then leave the layout.
export default function Welcome({ hasChat, name, personaId, memoryType, memoryTypes, onMemory, onSuggest, conversations, onOpenChat }) {
  const refs = [useRef(null), useRef(null), useRef(null)]; // head, chips, lower
  const tops = useRef([0, 0, 0]);
  const [state, setState] = useState(hasChat ? "gone" : "shown");
  const [intro, setIntro] = useState(() => !introPlayed && !hasChat);

  useEffect(() => {
    if (!intro) return;
    introPlayed = true;
    const id = setTimeout(() => setIntro(false), 1400);
    return () => clearTimeout(id);
  }, [intro]);

  // While visible, remember where the blocks are (the chat layout takes them out of the flow on the next render)
  useLayoutEffect(() => {
    if (!hasChat && state === "shown") tops.current = refs.map((r) => r.current.offsetTop);
  });

  useLayoutEffect(() => {
    if (!hasChat) {
      refs.forEach((r) => (r.current.style.top = ""));
      setState("shown");
      return;
    }
    if (state !== "shown") return;
    refs.forEach((r, i) => (r.current.style.top = `${tops.current[i]}px`));
    setState("leaving");
    const id = setTimeout(() => setState("gone"), 240);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasChat]);

  const words = useMemo(() => greetingWords(name), [name]);
  const fullGreeting = words.map((w) => w.text).join(" ");
  const chips = suggestionsFor(personaId);
  const recent = useMemo(
    () => conversations.filter((c) => !c.is_archived).sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)).slice(0, 3),
    [conversations],
  );
  const common = { "data-state": state, "data-intro": intro || undefined, "aria-hidden": hasChat || undefined };

  return (
    <>
      <div className="welcome__head" ref={refs[0]} {...common}>
        <h2 aria-label={fullGreeting}>
          {words.map((w, i) => (
            <span key={i} aria-hidden="true">
              <span className="wl-w" style={{ "--i": i }}>
                <span className="wl-w__in">{w.em ? <em>{w.text}</em> : w.text}</span>
              </span>
              {i < words.length - 1 && " "}
            </span>
          ))}
        </h2>
        <p className="welcome__sub muted">Pick up a thread, or start something new.</p>
      </div>

      <div className="welcome__chips" ref={refs[1]} {...common}>
        {chips.map((text, i) => (
          <button key={text} type="button" className="wl-chip ui-wl" style={{ "--i": i }} tabIndex={hasChat ? -1 : undefined} onClick={() => onSuggest(text)}>
            {text}
          </button>
        ))}
      </div>

      <div className="welcome__lower" ref={refs[2]} {...common}>
        <p className="label wl-label" id="wl-mem-label">How should I remember this chat?</p>
        <MemoryCards memoryTypes={memoryTypes} value={memoryType} onChange={onMemory} intro={intro} disabled={hasChat} />

        {recent.length > 0 && (
          <section className="wl-recent" aria-labelledby="wl-recent-label">
            <p className="label wl-label" id="wl-recent-label">Continue where you left off</p>
            <ul>
              {recent.map((c) => (
                <li key={c.id}>
                  <button type="button" className="wl-row ui-wl" tabIndex={hasChat ? -1 : undefined} onClick={() => onOpenChat(c.id)}>
                    <span className="wl-row__title">{c.title}</span>
                    <span className="wl-row__meta muted">{timeAgo(c.updated_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}

// 2x2 radio cards. One ring (border + check badge) slides to the selected card: it moves by transform only; its size is set, never animated.
function MemoryCards({ memoryTypes, value, onChange, intro, disabled }) {
  const grid = useRef(null);
  const ring = useRef(null);
  const [placed, setPlaced] = useState(false); // false until the ring has its first position (it must not travel in from 0,0)
  const idx = memoryTypes.findIndex((m) => m.id === value);

  const place = () => {
    const card = grid.current?.querySelectorAll(".mem-card")[idx];
    const r = ring.current;
    if (!card || !r || !card.offsetWidth) return;
    r.style.width = `${card.offsetWidth}px`;
    r.style.height = `${card.offsetHeight}px`;
    r.style.transform = `translate(${card.offsetLeft}px, ${card.offsetTop}px)`;
  };
  useLayoutEffect(() => {
    place();
    setPlaced(true);
  });
  useEffect(() => {
    const ro = new ResizeObserver(place);
    ro.observe(grid.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx]);

  // Each card plays its illustration once when it first scrolls into view (after the entrance has finished)
  useEffect(() => {
    const timers = new Set();
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((en) => {
          if (!en.isIntersecting) return;
          io.unobserve(en.target);
          const t1 = setTimeout(() => {
            en.target.dataset.play = "1";
            const t2 = setTimeout(() => delete en.target.dataset.play, 1800);
            timers.add(t2);
          }, intro ? 1100 : 150);
          timers.add(t1);
        }),
      { threshold: 0.6 },
    );
    grid.current.querySelectorAll(".mem-card").forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      timers.forEach(clearTimeout);
    };
    // once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (e) => {
    const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    const next = memoryTypes[(Math.max(idx, 0) + dir + memoryTypes.length) % memoryTypes.length];
    onChange(next.id);
    requestAnimationFrame(() => grid.current.querySelector(`[data-id="${next.id}"]`)?.focus());
  };

  return (
    <div className="mem-cards" ref={grid} role="radiogroup" aria-labelledby="wl-mem-label" onKeyDown={onKeyDown}>
      {memoryTypes.map((m, i) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          data-id={m.id}
          aria-checked={m.id === value}
          tabIndex={disabled ? -1 : m.id === value || (idx < 0 && i === 0) ? 0 : -1}
          className="mem-card ui-wl"
          style={{ "--i": i }}
          onClick={() => onChange(m.id)}
        >
          <MemoryArt id={m.id} />
          <span className="mem-card__txt">
            <strong>{m.label}</strong>
            <span className="muted">{m.hint}</span>
          </span>
        </button>
      ))}
      <span className="mem-ring" ref={ring} data-ready={placed && idx >= 0 ? "true" : "false"} aria-hidden="true">
        <span className="mem-ring__badge">
          <Icon name="check" size={12} strokeWidth={3} />
        </span>
      </span>
    </div>
  );
}
