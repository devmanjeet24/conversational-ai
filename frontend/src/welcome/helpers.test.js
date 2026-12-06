import { describe, expect, it } from "vitest";
import { firstNameOf, greetingFor, greetingWords, suggestionsFor } from "./helpers.js";

const at = (h) => new Date(2026, 0, 1, h, 0, 0);

describe("greetingFor", () => {
  it("follows the local hour", () => {
    expect(greetingFor(at(4))).toBe("Good evening");
    expect(greetingFor(at(5))).toBe("Good morning");
    expect(greetingFor(at(11))).toBe("Good morning");
    expect(greetingFor(at(12))).toBe("Good afternoon");
    expect(greetingFor(at(16))).toBe("Good afternoon");
    expect(greetingFor(at(17))).toBe("Good evening");
  });
});

describe("greetingWords", () => {
  it("ends with the italic first name", () => {
    expect(greetingWords("Manjeet Kumar", at(9))).toEqual([
      { text: "Good", em: false },
      { text: "morning,", em: false },
      { text: "Manjeet.", em: true },
    ]);
  });
  it("works without a name", () => {
    expect(greetingWords("", at(9)).map((w) => w.text).join(" ")).toBe("Good morning.");
    expect(firstNameOf(null)).toBe("");
  });
});

describe("suggestionsFor", () => {
  it("gives three per persona and a fallback", () => {
    expect(suggestionsFor("code_helper")).toHaveLength(3);
    expect(suggestionsFor("nope")).toHaveLength(3);
    expect(suggestionsFor("code_helper")).not.toEqual(suggestionsFor("study_buddy"));
  });
});
