// The six steps of one answer, in order. The server reports each one as it finishes (a "stage" event);
// a step with no report yet is "active" if every step before it is done, otherwise "todo".
export const STEPS = [
  { name: "message", label: "Message", icon: "stepMessage" },
  { name: "context", label: "Context", icon: "layers" },
  { name: "lookup", label: "Lookup", icon: "search" },
  { name: "reason", label: "Reason", icon: "stepReason" },
  { name: "stream", label: "Stream", icon: "stepStream" },
  { name: "remember", label: "Remember", icon: "stepRemember" },
];
const NAMES = new Set(STEPS.map((s) => s.name));

// stages: { [name]: { detail, ok } }. Unknown names are ignored, so a newer server cannot break an older page.
export function applyStage(stages, ev) {
  if (!ev || !NAMES.has(ev.name)) return stages;
  return { ...stages, [ev.name]: { detail: String(ev.detail || "").slice(0, 200), ok: ev.ok !== false } };
}

// [{ name, label, icon, state: "done" | "failed" | "active" | "todo", detail }]
export function stepStates(stages) {
  let activeTaken = false;
  return STEPS.map((s) => {
    const got = stages[s.name];
    if (got) return { ...s, state: got.ok ? "done" : "failed", detail: got.detail };
    if (!activeTaken) {
      activeTaken = true;
      return { ...s, state: "active", detail: "" };
    }
    return { ...s, state: "todo", detail: "" };
  });
}

// Friendly names for the tools the server may report. An unknown name is shown as sent (with _ turned into spaces).
export const TOOL_LABELS = {
  calculator: "calculator",
  get_current_datetime: "date and time",
  search_memory: "memory",
  search_knowledge_base: "documents",
};
export const toolLabel = (name) => TOOL_LABELS[name] || String(name || "tool").replace(/_/g, " ").slice(0, 40);

// The "tool" event: { name, status: "start" | "done", ok }. Returns the tool being used now, or null once it finished.
export function applyTool(ev) {
  if (!ev || typeof ev.name !== "string") return null;
  return ev.status === "start" ? { name: ev.name } : null;
}

// The one line under the row: the picked step, else the step in progress, else the last finished one.
export function detailLine(steps, picked, tool = null) {
  if (tool) return `Using ${toolLabel(tool.name)}…`;
  const pick = picked && steps.find((s) => s.name === picked && (s.state === "done" || s.state === "failed"));
  if (pick) return `${pick.label}: ${pick.detail}`;
  const active = steps.find((s) => s.state === "active");
  if (active) return `${active.label}…`;
  const last = [...steps].reverse().find((s) => s.detail);
  return last ? `${last.label}: ${last.detail}` : "";
}

export const STATE_WORD = { done: "done", failed: "did not finish", active: "in progress", todo: "waiting" };
