import { useRef } from "react";
import { AiAvatar, Badge, Kbd } from "../ui";
import { MEMORY_TYPES } from "../memoryTypes.js";
import { useToast } from "../toast/ToastProvider.jsx";
import { DEFAULTS, LIMIT_MAX, LIMIT_MIN, LIMIT_STEP, setPrefs, usePrefs } from "../prefs.js";
import { Row, Section, Stepper, useSaved } from "./parts.jsx";

// ---- Memory defaults: what a NEW chat starts with. Kept in this browser.
export function MemoryDefaultsSection({ personas }) {
  const prefs = usePrefs();
  const { toast } = useToast();
  const [saved, flash] = useSaved();
  const last = useRef(0);
  const change = (patch) => {
    setPrefs(patch);
    flash();
    // one toast per burst of changes
    if (Date.now() - last.current > 2500) toast.success("Defaults saved", { description: "New chats start with these." });
    last.current = Date.now();
  };
  return (
    <Section title="Memory defaults">
      <Row id="sp-persona" label="Default persona" hint="Who a new chat talks to." saved={saved}>
        <select id="sp-persona" className="ui-sp-select" value={prefs.defaultPersona} onChange={(e) => change({ defaultPersona: e.target.value })}>
          {(personas.length ? personas : [{ id: DEFAULTS.defaultPersona, name: "General Assistant" }]).map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </Row>
      <Row id="sp-memory" label="Default memory type" hint="How a new chat remembers. “Match the persona” uses the memory each persona recommends (Hybrid if it has none).">
        <select id="sp-memory" className="ui-sp-select" value={prefs.defaultMemory} onChange={(e) => change({ defaultMemory: e.target.value })}>
          <option value="auto">Match the persona</option>
          {MEMORY_TYPES.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </select>
      </Row>
      <Row id="sp-limit" label="Token limit" hint="Used by the counter and the over-limit warning in the message box. The server still builds every prompt for 4,000 tokens.">
        <Stepper id="sp-limit" label="token limit" value={prefs.tokenLimit} min={LIMIT_MIN} max={LIMIT_MAX} step={LIMIT_STEP} format={(v) => v.toLocaleString("en-US")} onChange={(tokenLimit) => change({ tokenLimit })} />
      </Row>
    </Section>
  );
}

// ---- Personas: view only
export function PersonasSection({ personas }) {
  return (
    <Section title="Personas" description="The assistants you can chat with. This list is view only.">
      <ul className="sp-personas">
        {personas.map((p) => (
          <li key={p.id} className="sp-persona">
            <AiAvatar name={p.name} size={32} tone />
            <div className="sp-persona__text">
              <strong>{p.name}</strong>
              <span className="sp-hint">{p.personality}</span>
            </div>
            <Badge>{MEMORY_TYPES.find((m) => m.id === p.default_memory)?.label || p.default_memory}</Badge>
          </li>
        ))}
        {personas.length === 0 && <li className="sp-hint">No personas loaded.</li>}
      </ul>
    </Section>
  );
}

// ---- Shortcuts
export function ShortcutsSection({ mod, keys }) {
  const rows = [
    ["New chat", keys.newChat],
    ["Search chats and commands", keys.search],
    ["Toggle sidebar", `${mod}B`],
    ["Toggle memory", `${mod}.`],
    ["Settings", `${mod},`],
    ["Send message", "Enter"],
    ["New line", "Shift+Enter"],
  ];
  return (
    <Section title="Shortcuts">
      <dl className="sp-keys">
        {rows.map(([label, key]) => (
          <div key={label} className="sp-keys__row">
            <dt>{label}</dt>
            <dd><Kbd>{key}</Kbd></dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
