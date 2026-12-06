// Pure helpers for the empty state (unit-tested in helpers.test.js)

// Local-time greeting: 05-11 morning, 12-16 afternoon, otherwise evening
export function greetingFor(date = new Date()) {
  const h = date.getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  return "Good evening";
}

export const firstNameOf = (name) => String(name || "").trim().split(/\s+/)[0] || "";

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

// Three starter prompts per persona id. Unknown personas get the generic set.
const GENERIC = ["Help me plan my week", "Explain something I'm curious about", "Draft a short message for me"];
export const SUGGESTIONS = {
  general_assistant: GENERIC,
  code_helper: ["Review this function for bugs", "Explain how async/await works", "Help me design a REST API"],
  creative_writer: ["Write the opening of a short story", "Give me ten title ideas", "Describe a rainy city at night"],
  business_analyst: ["Outline a market analysis", "Which metrics should I track?", "Summarise pros and cons of a pricing change"],
  study_buddy: ["Quiz me on a topic", "Explain a concept like I'm new to it", "Make a one-week study plan"],
};
export const suggestionsFor = (personaId) => SUGGESTIONS[personaId] || GENERIC;
