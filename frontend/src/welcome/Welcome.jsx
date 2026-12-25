import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../ui";
import { timeAgo } from "../memory/helpers.js";
import { MEMORY_TYPES } from "../memoryTypes.js";
import { greetingWords, recentChats, suggestionsFor } from "./helpers.js";
import { useRecentInfo } from "./useRecentInfo.js";

let introPlayed = false; // the entrance plays once per page load; coming back via "New chat" shows the screen as it is

// The empty state: greeting, (the message box sits here, by CSS order), suggestion cards, recent chats.
// The memory type is chosen in the message box (the Memory chip), not here.
// When a chat opens the three blocks fade up and out (200ms) where they were, then leave the layout.
export default function Welcome({ hasChat, name, personaId, onSuggest, conversations, onOpenChat, onViewAll }) {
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
  const recent = useMemo(() => recentChats(conversations, 4), [conversations]);
  const info = useRecentInfo(hasChat ? [] : recent);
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
        <p className="welcome__sub">Pick up a thread, or start something new.</p>
      </div>

      <div className="welcome__chips" ref={refs[1]} {...common}>
        {chips.map((s, i) => (
          <button key={s.text} type="button" className="wl-chip ui-wl" style={{ "--i": i }} data-c={i + 1} tabIndex={hasChat ? -1 : undefined} onClick={() => onSuggest(s.text)}>
            <span className="wl-chip__ic"><Icon name={s.icon} size={16} /></span>
            <span className="wl-chip__txt">{s.text}</span>
          </button>
        ))}
      </div>

      <div className="welcome__lower" ref={refs[2]} {...common} data-empty={recent.length === 0 || undefined}>
        {recent.length > 0 && (
          <section className="wl-recent" aria-labelledby="wl-recent-label">
            <div className="wl-recent__head">
              <p className="label wl-label" id="wl-recent-label">Continue where you left off</p>
              <button type="button" className="wl-all ui-wl" tabIndex={hasChat ? -1 : undefined} onClick={onViewAll}>
                View all
              </button>
            </div>
            <ul>
              {recent.map((c, i) => {
                const mem = MEMORY_TYPES.find((m) => m.id === c.memory_type);
                const extra = info[c.id];
                return (
                  <li key={c.id} style={{ "--i": i }}>
                    <button type="button" className="wl-row ui-wl" tabIndex={hasChat ? -1 : undefined} onClick={() => onOpenChat(c.id)}>
                      <span className="wl-row__title">{c.title}</span>
                      <span className="wl-row__preview">{extra?.preview || "\u00a0"}</span>
                      <span className="wl-row__meta">
                        <span className="wl-row__mem"><span className="type-dot" data-mem={c.memory_type} aria-hidden="true" />{mem?.label || c.memory_type}</span>
                        {extra?.count > 0 && <span className="wl-row__count tnum">{extra.count} {c.memory_type === "kg" ? "nodes" : "entities"}</span>}
                        <span className="wl-row__time">{timeAgo(c.updated_at)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
