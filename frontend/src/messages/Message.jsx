import { memo, useEffect, useRef, useState } from "react";
import { AiAvatar, Icon, IconButton, IconSwap, Menu, Tooltip } from "../ui";
import { parseDate } from "../sidebar/grouping.js";
import { copyText } from "./clipboard.js";
import { useFeedback } from "./feedback.js";
import Markdown from "./Markdown.jsx";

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

function Thumb({ kind, value, onToggle }) {
  const on = value === kind;
  const [pop, setPop] = useState(0);
  return (
    <Tooltip content={kind === "up" ? "Good reply" : "Bad reply"} side="bottom">
      <IconButton
        size="sm"
        className="m-thumb"
        label={kind === "up" ? "Good reply" : "Bad reply"}
        aria-pressed={on}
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

function Message({ message, persona, latest = false, live = false, settling = false, fresh = false, marks, dot, onRegenerate, onEdit, isNew = false }) {
  const bodyRef = useRef(null);
  const [feedback, setFeedback] = useFeedback(message.id);
  const user = message.role === "user";
  const name = persona?.name || "Assistant";
  const streaming = live || settling;
  const thinking = live && !message.content;

  if (user) {
    return (
      <article className="m-turn m-turn--user" aria-label="You said" data-message-id={message.id} data-new={isNew || undefined}>
        <div className="m-bubble">{message.content}</div>
        <div className="m-actions m-actions--user">
          <CopyButton getText={() => message.content} align="end" />
          <Tooltip content="Edit in the message box" side="bottom" align="end">
            <IconButton size="sm" label="Edit message" onClick={() => onEdit?.(message.content)}>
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
          <Thumb kind="up" value={feedback} onToggle={setFeedback} />
          <Thumb kind="down" value={feedback} onToggle={setFeedback} />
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
