import { memo, useEffect, useId, useRef, useState } from "react";
import { AiAvatar, Button, Icon, IconButton, IconSwap, Menu, Tooltip } from "../ui";
import { parseDate } from "../sidebar/grouping.js";
import { copyText } from "./clipboard.js";
import { useFeedback } from "./feedback.js";
import Markdown from "./Markdown.jsx";
import Attachments from "./Attachments.jsx";
import { toolLabel } from "../pipeline/steps.js";
import { useToast } from "../toast/ToastProvider.jsx";
import { readAloudSupported, speakableText, useReadAloud } from "../voice/speech.js";

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const clock = (m) => {
  const d = m.created_at ? parseDate(m.created_at) : new Date();
  return Number.isNaN(d?.getTime?.()) ? "" : timeFmt.format(d);
};

function Thinking() {
  return (
    <span className="m-think" role="img" aria-label="Thinking">
      <i /><i /><i />
    </span>
  );
}

function CopyButton({ getText, label = "Copy", align = "center" }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return undefined;
    const id = setTimeout(() => setDone(false), 1800);
    return () => clearTimeout(id);
  }, [done]);
  return (
    <Tooltip content={done ? "Copied" : label} side="bottom" align={align}>
      <IconButton size="sm" label={done ? "Copied" : label} onClick={async () => (await copyText(getText())) && setDone(true)}>
        <IconSwap names={["copy", "check"]} active={done ? "check" : "copy"} />
      </IconButton>
    </Tooltip>
  );
}

const MAX_EDIT_CHARS = 32000; // the server's limit for one message

// A sent message turned into a small editor. Ctrl/Cmd+Enter sends, Esc cancels.
function EditBox({ initial, onCancel, onSave }) {
  const [text, setText] = useState(initial);
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  // Grow with the text (up to the CSS max-height)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  const clean = text.trim();
  const canSave = !!clean && clean !== initial.trim() && clean.length <= MAX_EDIT_CHARS;
  const save = () => canSave && onSave(clean);
  return (
    <div className="m-edit">
      <textarea
        ref={ref}
        className="m-edit__input"
        aria-label="Edit your message"
        value={text}
        rows={1}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            save();
          }
        }}
      />
      <p className="m-edit__hint">This replaces everything after this message. What the memory learned from those messages is taken back.</p>
      <div className="m-edit__bar">
        <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button size="sm" disabled={!canSave} onClick={save}>Save and send</Button>
      </div>
    </div>
  );
}

const LEARNED_SHOWN = 6; // more than this folds into "+N more"

// What the memory picked up from the message above this reply. Each chip can be taken back with its X.
function Learned({ items, onForget }) {
  const [all, setAll] = useState(false);
  const list = all ? items : items.slice(0, LEARNED_SHOWN);
  const hidden = items.length - list.length;
  return (
    <div className="m-learned" role="group" aria-label="Remembered from your message">
      <span className="m-learned__label">
        <Icon name="layers" size={14} />
        Remembered
      </span>
      {list.map((it) => (
        <span className="m-learned__chip" key={`${it.kind}-${it.id}`} data-kind={it.kind}>
          <span className="m-learned__text">
            {it.text}
            {it.note === "updated" && <em className="m-learned__note"> updated</em>}
          </span>
          {it.removable && (
            <button type="button" className="m-learned__x" aria-label={`Forget: ${it.text}${it.note === "updated" ? " (update)" : ""}`} onClick={() => onForget?.(it)}>
              <Icon name="close" size={12} />
            </button>
          )}
        </span>
      ))}
      {hidden > 0 && (
        <button type="button" className="m-learned__more" onClick={() => setAll(true)}>
          +{hidden} more
        </button>
      )}
    </div>
  );
}

// The document pieces a reply was based on: a one-line summary that opens into file, place and a short snippet for each.
function Sources({ items }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const files = [...new Set(items.map((s) => s.filename))];
  const summary = files.length > 2 ? `${files.slice(0, 2).join(", ")} +${files.length - 2}` : files.join(", ");
  return (
    <div className="m-sources" role="group" aria-label="Sources for this reply">
      <button type="button" className="m-sources__toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}>
        <Icon name="book" size={14} />
        <span className="m-sources__label">Sources ({items.length})</span>
        <span className="m-sources__files">{summary}</span>
        <Icon name="chevronDown" size={14} className="m-sources__chev" />
      </button>
      {open && (
        <ol id={listId} className="m-sources__list">
          {items.map((s, i) => (
            <li className="m-sources__item" key={`${s.document_id}-${s.position}-${i}`} title={`Match ${Math.round(s.score * 100)}%`}>
              <span className="m-sources__file">{s.filename}</span>
              <span className="m-sources__place">part {s.position + 1}</span>
              <span className="m-sources__snippet">{s.snippet}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// Which tools the answer used (names only: the server never keeps what was typed into them or what came back).
function ToolsUsed({ items }) {
  const labels = items.map((t) => `${toolLabel(t.name)}${t.ok === false ? " (failed)" : ""}`);
  return (
    <p className="m-tools" aria-label="Tools used for this reply">
      <Icon name="wrench" size={14} />
      <span className="m-tools__label">Tools</span>
      <span className="m-tools__names">{labels.join(", ")}</span>
    </p>
  );
}

// Reads the reply out loud (and stops). Not shown in browsers that cannot speak.
function ReadAloud({ id, getBody }) {
  const [reading, toggle] = useReadAloud(id, () => speakableText(getBody()));
  return (
    <Tooltip content={reading ? "Stop reading" : "Read aloud"} side="bottom">
      <IconButton size="sm" label={reading ? "Stop reading" : "Read aloud"} aria-pressed={reading} onClick={toggle}>
        <IconSwap names={["volume", "stop"]} active={reading ? "stop" : "volume"} />
      </IconButton>
    </Tooltip>
  );
}

function Thumb({ kind, value, onToggle, disabled }) {
  const on = value === kind;
  const [pop, setPop] = useState(0);
  return (
    <Tooltip content={kind === "up" ? "Good reply" : "Bad reply"} side="bottom">
      <IconButton
        size="sm"
        className="m-thumb"
        label={kind === "up" ? "Good reply" : "Bad reply"}
        aria-pressed={on}
        disabled={disabled}
        onClick={() => {
          onToggle(kind);
          if (!on) setPop((n) => n + 1);
        }}
      >
        <span key={pop} className="m-pop" data-pop={pop > 0 && on ? "true" : undefined}>
          <Icon name={kind === "up" ? "thumbUp" : "thumbDown"} />
        </span>
      </IconButton>
    </Tooltip>
  );
}

function Message({ message, persona, latest = false, live = false, settling = false, fresh = false, marks, dot, onRegenerate, onEdit, isNew = false, onEditSave, learned, onForget }) {
  const bodyRef = useRef(null);
  const [editing, setEditing] = useState(false);
  const { toast } = useToast();
  const [feedback, setFeedback, rateable] = useFeedback(message, message.conversation_id, (m) => toast.error("Could not save your rating", { description: m }));
  const user = message.role === "user";
  const name = persona?.name || "Assistant";
  const streaming = live || settling;
  const thinking = live && !message.content;

  if (user) {
    // A saved message is edited in place (and replaces what came after it); one that failed to send goes back into the message box
    const inPlace = !!onEditSave && typeof message.id === "string" && !/^(tmp|local)-|^failed$/.test(message.id);
    if (editing && inPlace) {
      return (
        <article className="m-turn m-turn--user m-turn--editing" aria-label="Editing your message" data-message-id={message.id}>
          <EditBox
            initial={message.content}
            onCancel={() => setEditing(false)}
            onSave={(text) => {
              setEditing(false);
              onEditSave(message, text);
            }}
          />
        </article>
      );
    }
    return (
      <article className="m-turn m-turn--user" aria-label="You said" data-message-id={message.id} data-new={isNew || undefined}>
        <Attachments items={message.attachments} />
        <div className="m-bubble">{message.content}</div>
        <div className="m-actions m-actions--user">
          <CopyButton getText={() => message.content} align="end" />
          <Tooltip content={inPlace ? "Edit message" : "Edit in the message box"} side="bottom" align="end">
            <IconButton size="sm" label="Edit message" onClick={() => (inPlace ? setEditing(true) : onEdit?.(message.content))}>
              <Icon name="edit" />
            </IconButton>
          </Tooltip>
        </div>
      </article>
    );
  }

  return (
    <article className="m-turn m-turn--ai" aria-label={`${name} replied`} data-message-id={message.id} data-latest={latest || undefined} data-streaming={streaming || undefined}>
      <header className="m-head">
        <AiAvatar name={persona?.name} size={20} tone />
        <span className="m-name">{name}</span>
        {!thinking && <time className="m-time" dateTime={message.created_at}>{clock(message)}</time>}
        {thinking && <Thinking />}
      </header>
      {message.content ? (
        <div ref={bodyRef} className="m-body">
          <Markdown text={message.content} streaming={streaming} fresh={fresh} marks={marks} dot={dot} />
        </div>
      ) : null}
      {!streaming && message.tools?.length > 0 && <ToolsUsed items={message.tools} />}
      {!streaming && message.sources?.length > 0 && <Sources items={message.sources} />}
      {!streaming && learned?.length > 0 && <Learned items={learned} onForget={onForget} />}
      {!streaming && message.content && (
        <div className="m-actions">
          <CopyButton getText={() => message.content} />
          {latest && onRegenerate && (
            <Tooltip content="Regenerate" side="bottom">
              <IconButton size="sm" label="Regenerate reply" onClick={onRegenerate}>
                <Icon name="regenerate" />
              </IconButton>
            </Tooltip>
          )}
          {readAloudSupported() && <ReadAloud id={message.id} getBody={() => bodyRef.current} />}
          <Thumb kind="up" value={feedback} onToggle={setFeedback} disabled={!rateable} />
          <Thumb kind="down" value={feedback} onToggle={setFeedback} disabled={!rateable} />
          <Menu
            label="More actions"
            align="start"
            side="bottom"
            items={[
              { label: "Copy as Markdown", icon: "fileText", onSelect: () => copyText(message.content) },
              { label: "Copy as plain text", icon: "alignLeft", onSelect: () => copyText(bodyRef.current?.innerText ?? message.content) },
            ]}
            trigger={(p) => (
              <Tooltip content="More" side="bottom">
                <IconButton {...p} size="sm" label="More actions">
                  <Icon name="more" />
                </IconButton>
              </Tooltip>
            )}
          />
        </div>
      )}
    </article>
  );
}

export default memo(Message);
