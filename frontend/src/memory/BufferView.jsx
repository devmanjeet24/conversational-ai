import { fmt } from "../composer/helpers.js";

// Buffer memory: the messages the prompt keeps word for word. One bar shows the window (each message is a segment sized by its
// tokens), the list names each message, and the next one to fall out of the window is marked.
export default function BufferView({ buffer, loaded }) {
  if (loaded && (!buffer || buffer.messages.length === 0)) return <p className="mem-empty">The window is empty. Messages you send are kept here word for word.</p>;
  if (!buffer) return null;
  const kept = buffer.messages.filter((m) => m.retained);
  const dropped = buffer.messages.filter((m) => !m.retained);
  const pct = Math.min(100, Math.round((buffer.used_tokens / buffer.budget) * 100));
  const next = buffer.messages.find((m) => m.next_drop);
  return (
    <div className="buf">
      <p className="buf__sum mem-stagger" style={{ "--i": 1 }}>
        <strong>{fmt(buffer.used_tokens)}</strong> of {fmt(buffer.budget)} tokens in the window <span className="buf__pct">{pct}%</span>
      </p>
      <div className="buf__bar mem-stagger" style={{ "--i": 2, gridTemplateColumns: kept.map((m) => `${Math.max(m.tokens, 4)}fr`).join(" ") }} role="img" aria-label={`${kept.length} messages in the window, ${pct}% full${next ? ", the oldest middle message drops next" : ""}`}>
        {kept.map((m) => (
          <span key={m.id} className="buf__seg" data-role={m.role} data-next={m.next_drop || undefined} data-protected={m.protected || undefined} />
        ))}
      </div>
      <p className="buf__note mem-stagger" style={{ "--i": 3 }}>
        {dropped.length > 0 ? `${dropped.length} older ${dropped.length === 1 ? "message was" : "messages were"} already left out. ` : ""}
        {next ? "The marked message drops next. The first two and last three messages always stay." : "Nothing drops until the window is full. The first two and last three messages always stay."}
      </p>
      <ol className="buf__list">
        {buffer.messages.map((m, i) => (
          <li key={m.id} className="buf__row mem-stagger" style={{ "--i": Math.min(4 + i, 8) }} data-retained={m.retained} data-next={m.next_drop || undefined}>
            <span className="buf__role">{m.role === "user" ? "You" : "AI"}</span>
            <span className="buf__text">{m.preview}</span>
            <span className="buf__tok">{m.next_drop ? "drops next" : m.retained ? `${m.tokens}` : "left out"}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
