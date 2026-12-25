import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Button, Icon } from "../ui";
import Message from "./Message.jsx";
import { useAutoscroll } from "./useAutoscroll.js";
import { useRowReveal } from "../scroll.js";
import PipelineStrip from "../pipeline/PipelineStrip.jsx";
import { usePrefs } from "../prefs.js";

// The conversation: a role="log" list. Newest text follows the stream only while the reader is near the bottom;
// otherwise a "New messages" pill appears. Errors render inline with a Retry button. Older turns use content-visibility.
const LEAVE_MS = 200; // the trailing dot scales out in 160ms

const MessageList = forwardRef(function MessageList(
  { scrollRef, onScroll, messages, persona, streaming, settling, streamText, marks, dot, pipeline, turnError, onRetry, onRegenerate, onEdit, onEditSave, learned, onForget },
  ref
) {
  const contentRef = useRef(null);
  const auto = useAutoscroll(scrollRef, contentRef);
  useRowReveal(scrollRef, contentRef, ".m-turn", [messages.length]);

  // "Jump to latest": visible once the reader is more than 240px above the bottom. The count = turns that arrived since they left.
  const base = useRef({ n: 0, streaming: false });
  if (!auto.far) base.current = { n: messages.length, streaming };
  const unread = auto.far ? Math.max(0, messages.length - base.current.n) + (streaming && !base.current.streaming ? 1 : 0) : 0;
  useImperativeHandle(ref, () => ({ scrollToBottom: auto.scrollToBottom, sync: auto.sync }), [auto.scrollToBottom, auto.sync]);

  // One polite announcement when a reply finishes
  const [status, setStatus] = useState("");
  const wasStreaming = useRef(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    let id;
    if (wasStreaming.current && !streaming && !turnError) {
      setStatus("Reply finished");
      setLeaving(true);
      id = setTimeout(() => {
        setStatus("");
        setLeaving(false);
      }, 2500);
    }
    wasStreaming.current = streaming;
    return () => clearTimeout(id);
  }, [streaming, turnError]);

  const lastAi = [...messages].map((m) => m.role).lastIndexOf("assistant");
  const live = streaming && !settling;
  const showSteps = usePrefs().showSteps;

  // One flat list, so the "how I answered" strip keeps its place in the page when the streamed reply is swapped for the saved one
  const rows = messages.map((m, i) => (
    <Message
      key={i}
      message={m}
      persona={persona}
      isNew={typeof m.id === "string" && m.id.startsWith("tmp-")}
      latest={i === lastAi}
      fresh={leaving && i === lastAi}
      onRegenerate={streaming ? undefined : onRegenerate}
      onEdit={onEdit}
      onEditSave={streaming ? undefined : onEditSave}
      learned={m.role === "assistant" && messages[i - 1]?.role === "user" ? learned?.[messages[i - 1].id] : undefined}
      onForget={onForget}
    />
  ));
  const strip = pipeline && showSteps ? <PipelineStrip key="pipeline" stages={pipeline.stages} live={streaming} tool={pipeline.tool} /> : null;
  if (strip && !streaming && lastAi >= 0) rows.splice(lastAi, 0, strip);
  if (strip && streaming) rows.push(strip);
  if (streaming) {
    rows.push(
      <Message
        key="stream"
        message={{ id: "stream", role: "assistant", content: streamText }}
        persona={persona}
        live={live}
        settling={settling}
        fresh
        marks={marks}
        dot={settling ? "leaving" : "on"}
      />
    );
  }

  return (
    <div className="m-wrap">
      <div
        className="messages"
        ref={scrollRef}
        role="log"
        aria-label="Conversation"
        aria-live="off"
        aria-busy={streaming || undefined}
        onScroll={(e) => {
          auto.onScroll(e);
          onScroll?.(e);
        }}
      >
        <div className="m-col" ref={contentRef}>
          {messages.length === 0 && !streaming && !turnError && <p className="muted center pad">Say hello to start the conversation.</p>}
          {rows}
          {turnError && (
            <>
              <Message key="failed-user" message={{ id: "failed", role: "user", content: turnError.content }} onEdit={onEdit} />
              <div className="m-error" role="alert">
                <Icon name="alert" size="bar" />
                <div className="m-error__text">
                  <strong>The reply did not arrive</strong>
                  <p>{turnError.message}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={onRetry}>
                  <Icon name="regenerate" />
                  Retry
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
      <button
        type="button"
        className="m-pill"
        data-show={auto.far || undefined}
        aria-hidden={!auto.far || undefined}
        tabIndex={auto.far ? 0 : -1}
        onClick={() => auto.scrollToBottom("smooth")}
      >
        <Icon name="arrowDown" />
        Jump to latest
        {unread > 0 && <span className="m-pill__n tnum" aria-label={`${unread} new`}>{unread}</span>}
      </button>
      <div className="sr-only" role="status" aria-live="polite">{status}</div>
    </div>
  );
});

export default MessageList;
