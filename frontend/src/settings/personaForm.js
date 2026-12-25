// The rules of the "New persona" form (the server checks the same limits again).
export const LIMITS = { name: 100, description: 255, instructions: 8000 };

export function validatePersona({ name = "", description = "", instructions = "" }) {
  const errors = {};
  if (!name.trim()) errors.name = "Give the persona a name.";
  else if (name.trim().length > LIMITS.name) errors.name = `Use at most ${LIMITS.name} characters.`;
  if (description.trim().length > LIMITS.description) errors.description = `Use at most ${LIMITS.description} characters.`;
  if (!instructions.trim()) errors.instructions = "Write how this persona should answer.";
  else if (instructions.trim().length > LIMITS.instructions) errors.instructions = `Use at most ${LIMITS.instructions.toLocaleString("en-US")} characters.`;
  return errors;
}

// What is sent to the server. The id only has to be unique, so the page makes a random one.
export const personaPayload = ({ name, description = "", instructions, memory }, id) => ({
  id,
  name: name.trim(),
  personality: description.trim(),
  system_prompt: instructions.trim(),
  default_memory: memory || "hybrid",
});

export const newPersonaId = () => `p_${crypto.randomUUID().replaceAll("-", "")}`;
