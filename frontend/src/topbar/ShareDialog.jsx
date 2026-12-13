import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { Button, Icon, IconButton } from "../ui";
import { copyText } from "../messages/clipboard.js";

const linkFor = (token) => `${window.location.origin}/s/${token}`;

// Share a chat by link. Anyone with the link can READ the messages (no login); the owner can stop it at any time.
export default function ShareDialog({ chatId, title, onClose }) {
  const [status, setStatus] = useState(null); // { shared, token }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const root = useRef(null);
  const input = useRef(null);

  useEffect(() => {
    let alive = true;
    api
      .shareStatus(chatId)
      .then((s) => alive && setStatus(s))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [chatId]);

  // Esc closes this dialog only (not what is behind it); focus starts inside
  useEffect(() => {
    const prev = document.activeElement;
    root.current?.focus();
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      prev?.focus?.();
    };
  }, [onClose]);

  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      setStatus(await fn(chatId));
    } catch (e) {
      setError(e instanceof TypeError ? "Cannot reach the server." : e.message);
    }
    setBusy(false);
  };

  const url = status?.token ? linkFor(status.token) : "";
  const copy = async () => {
    input.current?.select();
    if (await copyText(url)) setCopied(true);
  };

  return (
    <div className="shd" role="dialog" aria-modal="true" aria-labelledby="shd-title" ref={root} tabIndex={-1} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="shd__panel">
        <div className="shd__head">
          <h3 id="shd-title">Share this chat</h3>
          <IconButton label="Close" onClick={onClose}><Icon name="close" /></IconButton>
        </div>
        <p className="shd__lead">
          {status?.shared
            ? "Anyone who has this link can read this chat, without logging in. They cannot write in it."
            : `Make a link to "${title || "this chat"}" that anyone can open to read it. They cannot write in it.`}
        </p>

        {status?.shared && (
          <div className="shd__link">
            <input ref={input} className="ui-sp-input" readOnly value={url} aria-label="Share link" onFocus={(e) => e.target.select()} />
            <Button variant="primary" onClick={copy}>{copied ? "Copied" : "Copy link"}</Button>
          </div>
        )}

        <ul className="shd__facts">
          <li>They see the messages, and new messages appear on the same link.</li>
          <li>They do not see your memory, the contents of files, your ratings, or your name and email. Files show only their names.</li>
          <li>Treat the link like a password: whoever has it can read the chat.</li>
        </ul>

        {error && <p className="shd__err" role="alert">{error}</p>}

        <div className="shd__bar">
          {!status && !error && <span className="shd__wait" role="status">Loading…</span>}
          {status && !status.shared && <Button variant="primary" loading={busy} onClick={() => run(api.shareCreate)}>Create link</Button>}
          {status?.shared && <Button variant="danger" loading={busy} onClick={() => run(api.shareStop)}>Stop sharing</Button>}
        </div>
      </div>
    </div>
  );
}
