import { useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth.jsx";
import { Button, Icon } from "../ui";
import { useToast } from "../toast/ToastProvider.jsx";
import { Row, Section } from "./parts.jsx";

const all = async () => {
  const [live, archived] = await Promise.all([api.conversations(false), api.conversations(true)]);
  return [...live, ...archived];
};

// Type-to-confirm: the button stays disabled until the exact phrase is typed.
function Confirm({ id, phrase, label, busy, onConfirm, children }) {
  const [text, setText] = useState("");
  const ok = text === phrase;
  return (
    <form
      className="sp-confirm"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok && !busy) onConfirm();
      }}
    >
      <label htmlFor={id} className="sp-hint">
        Type <strong>{phrase}</strong> to confirm.
      </label>
      <div className="sp-confirm__line">
        <input id={id} className="ui-sp-input" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck="false" aria-describedby={`${id}-d`} />
        <Button type="submit" variant="danger" disabled={!ok} loading={busy}>
          {label}
        </Button>
      </div>
      <p className="sp-hint" id={`${id}-d`}>{children}</p>
    </form>
  );
}

export default function DataSection({ onChatsChanged }) {
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const [exporting, setExporting] = useState(false);
  const [wiping, setWiping] = useState(false);
  const [removing, setRemoving] = useState(false);

  const exportAll = async () => {
    setExporting(true);
    try {
      const list = await all();
      const chats = [];
      for (const c of list) chats.push(await api.exportConversation(c.id));
      const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), account: { email: user.email, name: user.name }, chat_count: chats.length, chats }, null, 2)], { type: "application/json" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `conversational-ai-export-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast.success(`Exported ${chats.length} ${chats.length === 1 ? "chat" : "chats"}`, { description: a.download });
    } catch (e) {
      toast.error("Export failed", { description: e.message });
    } finally {
      setExporting(false);
    }
  };

  const wipe = async () => {
    setWiping(true);
    try {
      const list = await all();
      let done = 0;
      for (const c of list) {
        await api.deleteConversation(c.id);
        done += 1;
      }
      toast.success(done ? `Deleted ${done} ${done === 1 ? "chat" : "chats"}` : "There were no chats to delete");
    } catch (e) {
      toast.error("Could not delete every chat", { description: e.message });
    } finally {
      setWiping(false);
      onChatsChanged?.();
    }
  };

  const removeAccount = async () => {
    setRemoving(true);
    try {
      await api.deleteAccount();
      toast.success("Account deleted", { description: "All of its chats and memory are gone." });
      logout();
    } catch (e) {
      setRemoving(false);
      toast.error("Could not delete the account", { description: e.message });
    }
  };

  return (
    <>
      <Section title="Data and privacy">
        <Row label="Export all chats" hint="One JSON file with every chat, its messages and memory (archived chats included).">
          <Button variant="secondary" onClick={exportAll} loading={exporting}>
            <Icon name="export" />
            Export JSON
          </Button>
        </Row>
        <Row label="Delete all chats" hint="Removes every chat and its memory. Your account stays." stack>
          <Confirm id="sp-del-chats" phrase="DELETE" label="Delete all chats" busy={wiping} onConfirm={wipe}>
            This cannot be undone.
          </Confirm>
        </Row>
      </Section>
      <Section title="Danger zone" danger>
        <Row label="Delete account" hint="Permanently removes your account, every chat, all memory and your custom personas." stack>
          <Confirm id="sp-del-account" phrase="DELETE MY ACCOUNT" label="Delete account" busy={removing} onConfirm={removeAccount}>
            You will be signed out at once. There is no way to recover it.
          </Confirm>
        </Row>
      </Section>
    </>
  );
}
