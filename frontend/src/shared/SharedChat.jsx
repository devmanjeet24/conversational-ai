import { useEffect, useState } from "react";
import { api } from "../api";
import { Lockup } from "../brand/Logo.jsx";
import Markdown from "../messages/Markdown.jsx";
import { Icon } from "../ui";
import { parseDate } from "../sidebar/grouping.js";
import "../messages/messages.css";
import "./shared.css";

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

// A chat somebody shared by link: read-only, for anyone, no login. The owner can stop the link at any time.
export default function SharedChat({ token }) {
  const [state, setState] = useState({ phase: "loading" }); // loading | ready | gone | error

  // The address holds a secret: search engines must not index it and the browser must not pass it on as the Referer
  useEffect(() => {
    const tags = [["robots", "noindex, nofollow"], ["referrer", "no-referrer"]].map(([name, content]) => {
      const m = Object.assign(document.createElement("meta"), { name, content });
      document.head.appendChild(m);
      return m;
    });
    return () => tags.forEach((m) => m.remove());
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .sharedChat(token)
      .then((chat) => alive && setState({ phase: "ready", chat }))
      .catch((e) => alive && setState({ phase: e.status === 404 ? "gone" : "error", message: e.message }));
    return () => {
      alive = false;
    };
  }, [token]);

  useEffect(() => {
    if (state.phase === "ready") document.title = `${state.chat.title} (shared)`;
  }, [state]);

  const { phase, chat } = state;
  return (
    <div className="shr">
      <header className="shr__head">
        <a href="/" aria-label="Conversational AI home"><Lockup variant="full" size="lg" /></a>
      </header>
      <main className="shr__main">
        {phase === "loading" && <p className="shr__note" role="status">Loading…</p>}
        {phase === "gone" && (
          <div className="shr__gone" role="alert">
            <h1 className="display">This link does not work.</h1>
            <p>The chat may have been deleted, or its owner turned the link off.</p>
          </div>
        )}
        {phase === "error" && (
          <div className="shr__gone" role="alert">
            <h1 className="display">Could not open this chat.</h1>
            <p>{state.message || "Check your connection and reload."}</p>
          </div>
        )}
        {phase === "ready" && (
          <>
            <div className="shr__top">
              <h1 className="display shr__title">{chat.title}</h1>
              <p className="shr__meta">
                <Icon name="eye" size={14} /> Shared, read only. Conversation with {chat.persona_name}
                {chat.shared_at && !Number.isNaN(parseDate(chat.shared_at)?.getTime?.()) ? `, shared ${dateFmt.format(parseDate(chat.shared_at))}` : ""}.
              </p>
            </div>
            {chat.messages.length === 0 && <p className="shr__note">Nothing has been said in this chat yet.</p>}
            <div className="m-col shr__col">
              {chat.messages.map((m, i) =>
                m.role === "user" ? (
                  <article key={i} className="m-turn m-turn--user" aria-label="Question">
                    {m.attachments.length > 0 && (
                      <ul className="m-atts" aria-label="Attached files">
                        {m.attachments.map((a, j) => (
                          <li key={j}>
                            <span className="m-att m-att--file">
                              <Icon name={a.kind === "image" ? "file" : "fileText"} size={16} />
                              <span className="m-att__text"><span className="m-att__name">{a.filename}</span></span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="m-bubble">{m.content}</div>
                  </article>
                ) : (
                  <article key={i} className="m-turn m-turn--ai" aria-label={`${chat.persona_name} replied`}>
                    <div className="m-body"><Markdown text={m.content} /></div>
                  </article>
                ),
              )}
            </div>
          </>
        )}
      </main>
      <footer className="shr__foot">
        <a className="shr__cta" href="/">Start your own conversation with memory</a>
      </footer>
    </div>
  );
}
