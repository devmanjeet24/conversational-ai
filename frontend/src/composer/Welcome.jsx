import { useLayoutEffect, useRef, useState } from "react";

// The greeting and the four memory types shown while no chat is open. The message box sits between them (CSS order).
// When a chat opens, both blocks fade out (200ms) where they were, then leave the layout.
export default function Welcome({ hasChat, firstName, searchKey, memoryTypes }) {
  const head = useRef(null);
  const cards = useRef(null);
  const tops = useRef({ head: 0, cards: 0 });
  const [state, setState] = useState(hasChat ? "gone" : "shown");

  // While visible, remember where the blocks are (the chat layout takes them out of the flow on the next render)
  useLayoutEffect(() => {
    if (!hasChat && state === "shown") tops.current = { head: head.current.offsetTop, cards: cards.current.offsetTop };
  });

  useLayoutEffect(() => {
    if (!hasChat) {
      head.current.style.top = "";
      cards.current.style.top = "";
      setState("shown");
      return;
    }
    if (state !== "shown") return;
    head.current.style.top = `${tops.current.head}px`;
    cards.current.style.top = `${tops.current.cards}px`;
    setState("leaving");
    const id = setTimeout(() => setState("gone"), 240);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasChat]);

  return (
    <>
      <div className="welcome__head" ref={head} data-state={state} aria-hidden={hasChat || undefined}>
        <h2>Welcome, {firstName || "there"}</h2>
        <p className="muted">
          Type below to start a chat. The arrow beside “New chat” sets the persona and memory type, and {searchKey} searches your chats.
        </p>
      </div>
      <div className="welcome__cards" ref={cards} data-state={state} aria-hidden={hasChat || undefined}>
        <div className="mem-cards">
          {memoryTypes.map((m) => (
            <div className="mem-card" key={m.id}>
              <strong>{m.label}</strong>
              <span className="muted small">{m.hint}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
