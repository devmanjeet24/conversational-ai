// Pure helpers for the composer: drafts, token maths, thresholds.

const KEY = (id) => `draft:${id || "new"}`;

// Drafts persist per chat in localStorage ("new" = the welcome screen). Storage can be blocked, so every call is guarded.
export function readDraft(id) {
  try {
    return localStorage.getItem(KEY(id)) || "";
  } catch {
    return "";
  }
}
export function writeDraft(id, text) {
  try {
    if (text) localStorage.setItem(KEY(id), text);
    else localStorage.removeItem(KEY(id));
  } catch {
    /* blocked or full: the draft just does not persist */
  }
}

// The backend counts with tiktoken; ~4 characters per token is close enough for a live estimate while typing.
export const estimateTokens = (text) => Math.ceil((text || "").length / 4);

export const DEFAULT_BUDGET = 4000;
export const WARN_AT = 0.7; // 70% and up: warning
export const DANGER_AT = 0.9; // above 90%: danger

// used / budget come from the backend audit; draft is the estimated size of what is being typed.
// Over the limit = what is already in the prompt plus the draft would not fit the budget.
export function meterState({ used = 0, budget = DEFAULT_BUDGET, draft = 0 }) {
  const safeBudget = budget > 0 ? budget : DEFAULT_BUDGET;
  const pct = Math.min(1, Math.max(0, used / safeBudget));
  const overBy = Math.max(0, used + draft - safeBudget);
  const over = overBy > 0;
  let level = 0;
  if (pct > DANGER_AT || over) level = 2;
  else if (pct >= WARN_AT) level = 1;
  return { pct, level, over, overBy, used, budget: safeBudget };
}

// What happens when the limit is reached depends on the memory type. Kept honest: older messages are left out of the prompt.
export function limitNote(memoryType) {
  switch (memoryType) {
    case "summary":
      return "Older messages are summarised when the limit is reached.";
    case "entity":
      return "Older messages are left out when the limit is reached, but facts about people, projects and tools stay in memory.";
    case "kg":
      return "Older messages are left out when the limit is reached, but the relationships stay in the knowledge graph.";
    case "hybrid":
      return "Older messages are left out when the limit is reached, but the summary, the facts and the relationships stay in memory.";
    default:
      return "Older messages from the middle of the chat are left out when the limit is reached.";
  }
}

export const fmt = (n) => Number(n || 0).toLocaleString("en-US");
