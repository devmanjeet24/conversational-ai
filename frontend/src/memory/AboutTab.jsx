import { useMemo, useState } from "react";
import { Icon, IconButton } from "../ui";
import { timeAgo } from "./helpers.js";
import { useNow } from "./hooks.js";

// "About you": what the person told the AI about themselves. It belongs to the account (not to this chat) and is read in every chat.
// Active facts first, each with a Forget button. Replaced ones sit under "Earlier": visible, deletable, never sent to the AI.
export default function AboutTab({ about, loaded, onForget, onForgetAll }) {
  const now = useNow();
  const [showEarlier, setShowEarlier] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const facts = about?.facts || [];
  const active = useMemo(() => facts.filter((f) => f.status === "active"), [facts]);
  const earlier = useMemo(() => facts.filter((f) => f.status !== "active"), [facts]);
  const byId = useMemo(() => new Map(facts.map((f) => [f.id, f])), [facts]);

  if (!loaded) return null;
  if (!about)
    return <p className="mem-empty" role="status">“About you” could not be loaded. It will try again after your next message.</p>;

  return (
    <div className="about-tab">
      <p className="about-note mem-stagger" style={{ "--i": 1 }}>
        What you told me about yourself. It is used in <strong>every</strong> chat, not just this one.
        {active.length > 0 && <> {active.length} of {about.max_active} saved; the newest {about.prompt_max_facts} go into each reply.</>}
      </p>

      {active.length === 0 ? (
        <p className="mem-empty about-empty">
          Nothing yet. Say things like “my name is …”, “I live in …” or “my dog is called …” and they will appear here.
        </p>
      ) : (
        <ul className="about-list" aria-label="Facts about you">
          {active.map((f, i) => (
            <li key={f.id} className="about-row mem-stagger" style={{ "--i": Math.min(2 + i, 8) }}>
              <span className="about-text">{f.text}</span>
              <span className="about-meta">{timeAgo(f.updated_at, now)}</span>
              <IconButton className="about-del" label={`Forget: ${f.text}`} size="sm" onClick={() => onForget(f.id)}>
                <Icon name="delete" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      {earlier.length > 0 && (
        <section className="about-earlier" aria-label="Earlier">
          <button type="button" className="ui-mem-link about-toggle" aria-expanded={showEarlier} onClick={() => setShowEarlier((v) => !v)}>
            Earlier ({earlier.length})
          </button>
          {showEarlier && (
            <>
              <p className="about-note">Things that changed or are no longer true. The AI is never told these.</p>
              <ul className="about-list about-list--earlier" aria-label="Earlier facts">
                {earlier.map((f) => (
                  <li key={f.id} className="about-row">
                    <span className="about-text">
                      {f.text}
                      {byId.get(f.replaced_by) && <span className="about-by"> → now: {byId.get(f.replaced_by).text}</span>}
                    </span>
                    <IconButton className="about-del" label={`Forget earlier: ${f.text}`} size="sm" onClick={() => onForget(f.id)}>
                      <Icon name="delete" />
                    </IconButton>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {facts.length > 0 && (
        <div className="about-all">
          {confirmAll ? (
            <div className="about-confirm" role="alertdialog" aria-label="Forget everything about you">
              <span>Forget all {facts.length} {facts.length === 1 ? "fact" : "facts"}?</span>
              <button type="button" className="ui-btn ui-btn--danger ui-btn--sm" onClick={() => { setConfirmAll(false); onForgetAll(); }}>Yes, forget all</button>
              <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => setConfirmAll(false)}>Cancel</button>
            </div>
          ) : (
            <button type="button" className="ui-mem-link" onClick={() => setConfirmAll(true)}>Forget everything about me</button>
          )}
        </div>
      )}
    </div>
  );
}
