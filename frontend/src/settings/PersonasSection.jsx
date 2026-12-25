import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { AiAvatar, Badge, Button, Icon, IconButton, Input, Textarea } from "../ui";
import { MEMORY_TYPES } from "../memoryTypes.js";
import { useToast } from "../toast/ToastProvider.jsx";
import { DEFAULTS, setPrefs, usePrefs } from "../prefs.js";
import { Section } from "./parts.jsx";
import { LIMITS, newPersonaId, personaPayload, validatePersona } from "./personaForm.js";

const EMPTY = { name: "", description: "", instructions: "", memory: "" };

function NewPersonaForm({ onDone, onCreated }) {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const first = useRef(null);
  useEffect(() => first.current?.focus(), []);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const found = validatePersona(form);
    setErrors(found);
    setProblem("");
    if (Object.keys(found).length) {
      e.currentTarget.querySelector(`[name="${Object.keys(found)[0]}"]`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const made = await api.createPersona(personaPayload(form, newPersonaId()));
      await onCreated(made);
    } catch (err) {
      setProblem(err.message);
      setBusy(false);
    }
  };

  return (
    <form className="sp-pform" aria-label="New persona" onSubmit={submit} noValidate>
      <Input ref={first} name="name" label="Name" value={form.name} onChange={set("name")} maxLength={LIMITS.name} error={errors.name} />
      <Input name="description" label="Description" hint="One line shown in the persona list. Optional." value={form.description} onChange={set("description")} maxLength={LIMITS.description} error={errors.description} />
      <Textarea name="instructions" label="Instructions" hint="How it should answer. The AI reads this with every message." rows={5} value={form.instructions} onChange={set("instructions")} maxLength={LIMITS.instructions} error={errors.instructions} />
      <div className="ui-field">
        <label className="ui-field__label" htmlFor="sp-new-memory">Memory type</label>
        <select id="sp-new-memory" className="ui-sp-select" value={form.memory} onChange={set("memory")}>
          <option value="">Hybrid (recommended)</option>
          {MEMORY_TYPES.filter((m) => m.id !== "hybrid").map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </select>
      </div>
      {problem && <p className="sp-pform__problem" role="alert">{problem}</p>}
      <div className="sp-pform__actions">
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy}>Create persona</Button>
      </div>
    </form>
  );
}

// The assistants to chat with: the built-in ones, and your own (create and delete; no editing).
export default function PersonasSection({ personas, onChanged }) {
  const { toast } = useToast();
  const prefs = usePrefs();
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(null); // { id, error } while a delete is being asked about
  const [busy, setBusy] = useState(false);
  const addButton = useRef(null);
  const wasAdding = useRef(false);
  useEffect(() => {
    if (wasAdding.current && !adding) addButton.current?.focus();
    wasAdding.current = adding;
  }, [adding]);

  const created = async (persona) => {
    await onChanged();
    setAdding(false);
    toast.success("Persona created", { description: persona.name });
  };

  const remove = async (persona) => {
    setBusy(true);
    try {
      await api.deletePersona(persona.id);
      if (prefs.defaultPersona === persona.id) setPrefs({ defaultPersona: DEFAULTS.defaultPersona });
      await onChanged();
      setConfirm(null);
      toast.success("Persona deleted", { description: persona.name });
    } catch (err) {
      const inUse = err.status === 409 ? " Empty chats count too: “Clear empty chats” in the sidebar removes them." : "";
      setConfirm({ id: persona.id, error: err.message + inUse });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Personas" description="The assistants you can chat with. Built-in ones cannot be changed; you can add your own and delete them.">
      <ul className="sp-personas" aria-label="Personas">
        {personas.map((p) => (
          <li key={p.id} className="sp-persona">
            <AiAvatar name={p.name} size={32} tone />
            <div className="sp-persona__text">
              <strong>{p.name}</strong>
              <span className="sp-hint">{p.personality}</span>
            </div>
            <Badge>{MEMORY_TYPES.find((m) => m.id === p.default_memory)?.label || p.default_memory}</Badge>
            {!p.is_builtin && confirm?.id !== p.id && (
              <IconButton size="sm" label={`Delete ${p.name}`} onClick={() => setConfirm({ id: p.id })}>
                <Icon name="delete" />
              </IconButton>
            )}
            {confirm?.id === p.id && (
              <div className="sp-persona__confirm" role="group" aria-label={`Delete ${p.name}?`}>
                <span className="sp-hint">Delete this persona?</span>
                <Button size="xs" variant="ghost" autoFocus onClick={() => setConfirm(null)}>Cancel</Button>
                <Button size="xs" variant="danger" loading={busy} onClick={() => remove(p)} aria-label={`Confirm delete ${p.name}`}>Delete</Button>
                {confirm.error && <p className="sp-pform__problem" role="alert">{confirm.error}</p>}
              </div>
            )}
          </li>
        ))}
        {personas.length === 0 && <li className="sp-hint">No personas loaded.</li>}
      </ul>
      {adding ? (
        <NewPersonaForm onDone={() => setAdding(false)} onCreated={created} />
      ) : (
        <Button ref={addButton} onClick={() => setAdding(true)}>
          <Icon name="plus" />
          New persona
        </Button>
      )}
    </Section>
  );
}
