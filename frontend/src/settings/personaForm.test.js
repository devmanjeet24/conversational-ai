import { describe, expect, it } from "vitest";
import { LIMITS, newPersonaId, personaPayload, validatePersona } from "./personaForm.js";

const good = { name: "Chef", description: "Cooks", instructions: "Answer like a chef." };

describe("new persona form", () => {
  it("accepts a filled form, with or without a description", () => {
    expect(validatePersona(good)).toEqual({});
    expect(validatePersona({ ...good, description: "" })).toEqual({});
  });
  it("needs a name and instructions, and blank space does not count", () => {
    expect(Object.keys(validatePersona({ name: "   ", instructions: "\n " }))).toEqual(["name", "instructions"]);
  });
  it("keeps to the server's limits", () => {
    const long = (n) => "x".repeat(n);
    expect(validatePersona({ name: long(LIMITS.name), description: long(LIMITS.description), instructions: long(LIMITS.instructions) })).toEqual({});
    expect(Object.keys(validatePersona({ name: long(101), description: long(256), instructions: long(8001) }))).toEqual(["name", "description", "instructions"]);
  });
  it("sends trimmed values and Hybrid when no memory was picked", () => {
    expect(personaPayload({ name: " Chef ", instructions: " Cook. ", memory: "" }, "p_1")).toEqual({
      id: "p_1", name: "Chef", personality: "", system_prompt: "Cook.", default_memory: "hybrid",
    });
    expect(personaPayload({ ...good, memory: "kg" }, "p_2").default_memory).toBe("kg");
  });
  it("makes ids the server accepts, different every time", () => {
    const a = newPersonaId();
    expect(a).toMatch(/^[A-Za-z0-9_-]{1,50}$/);
    expect(newPersonaId()).not.toBe(a);
  });
});
