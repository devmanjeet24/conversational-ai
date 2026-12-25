// Pure helpers for the empty state (unit-tested in helpers.test.js)

// Local-time greeting: 05-11 morning, 12-16 afternoon, otherwise evening
export function greetingFor(date = new Date()) {
  const h = date.getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  return "Good evening";
}

// "manjeet kumar" -> "Manjeet": the first word, first letter capitalised
export const firstNameOf = (name) => {
  const w = String(name || "").trim().split(/\s+/)[0] || "";
  return w ? w.charAt(0).toLocaleUpperCase() + w.slice(1) : "";
};

// The greeting as words: ["Good", "morning,", "Manjeet."]; the last one is the italic name (none when the name is unknown)
export function greetingWords(name, date = new Date()) {
  const first = firstNameOf(name);
  const base = greetingFor(date).split(" ");
  const words = base.map((t) => ({ text: t, em: false }));
  if (!first) {
    words[words.length - 1].text += ".";
    return words;
  }
  words[words.length - 1].text += ",";
  words.push({ text: `${first}.`, em: true });
  return words;
}

// Three starter prompts per persona id, each with an icon (a name from ui/Icon.jsx). Several are about memory,
// because that is what this product is for. Unknown personas get the generic set.
const GENERIC = [
  { text: "Remember my project details", icon: "sparkles" },
  { text: "Plan a trip and track it", icon: "map" },
  { text: "Help me plan my week", icon: "calendar" },
];
export const SUGGESTIONS = {
  general_assistant: GENERIC,
  code_helper: [
    { text: "Review my code", icon: "code" },
    { text: "Remember my project's tech stack", icon: "layers" },
    { text: "Explain how async/await works", icon: "lightbulb" },
  ],
  creative_writer: [
    { text: "Start a story and remember the characters", icon: "penLine" },
    { text: "Give me ten title ideas", icon: "lightbulb" },
    { text: "Describe a rainy city at night", icon: "sparkles" },
  ],
  business_analyst: [
    { text: "Outline a market analysis", icon: "chart" },
    { text: "Track my project deadlines", icon: "calendar" },
    { text: "Summarise pros and cons of a price change", icon: "alignLeft" },
  ],
  study_buddy: [
    { text: "Quiz me and remember what I miss", icon: "quiz" },
    { text: "Explain a concept like I'm new to it", icon: "book" },
    { text: "Make a one-week study plan", icon: "calendar" },
  ],
};
export const suggestionsFor = (personaId) => SUGGESTIONS[personaId] || GENERIC;

// One line of plain text from a message (markdown marks and line breaks removed), cut at `max` characters
export function previewText(content, max = 120) {
  const t = String(content || "")
    .replace(/```[\s\S]*?```/g, " code ")
    .replace(/[*_`#>~|]/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

// A chat nobody wrote in yet that still has its default name: not worth a row or a card (the first reply gives it a real title)
export const isBlankChat = (c) => c.message_count === 0 && /^new conversation$/i.test(String(c.title || "").trim());

// The chats worth offering under "Continue": not archived, with something in them (nothing to continue otherwise), newest first
export const recentChats = (conversations, limit = 4) =>
  conversations
    .filter((c) => !c.is_archived && c.message_count > 0)
    .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
    .slice(0, limit);
