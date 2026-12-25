import { describe, expect, it } from "vitest";
import { chunkText, joinTranscript, langFor } from "./speech.js";

describe("joinTranscript", () => {
  it("puts one space between what was typed and what was said", () => {
    expect(joinTranscript("", "hello there")).toBe("hello there");
    expect(joinTranscript("Plan a trip", "to Goa")).toBe("Plan a trip to Goa");
    expect(joinTranscript("Plan a trip ", " to Goa ")).toBe("Plan a trip to Goa");
    expect(joinTranscript("line one\n", "line two")).toBe("line one\nline two");
  });
  it("leaves the text alone when nothing was heard", () => {
    expect(joinTranscript("typed", "")).toBe("typed");
    expect(joinTranscript("typed", "   ")).toBe("typed");
    expect(joinTranscript("typed", undefined)).toBe("typed");
  });
});

describe("langFor", () => {
  it("uses a Hindi voice for Devanagari and the browser language otherwise", () => {
    expect(langFor("नमस्ते दोस्त", "en-IN")).toBe("hi-IN");
    expect(langFor("Hello, kaise ho?", "en-IN")).toBe("en-IN");
    expect(langFor("Hello", "")).toBe("en-US");
  });
});

describe("chunkText", () => {
  it("keeps short text in one piece and splits by sentence when it is long", () => {
    expect(chunkText("Hello there. How are you?")).toEqual(["Hello there. How are you?"]);
    const long = Array.from({ length: 12 }, (_, i) => `This is sentence number ${i + 1} of the reply.`).join(" ");
    const parts = chunkText(long);
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.every((p) => p.length <= 180)).toBe(true);
    expect(parts.join(" ")).toBe(long); // nothing lost, nothing added
  });
  it("breaks one very long sentence at word boundaries", () => {
    const parts = chunkText("word ".repeat(100).trim(), 50);
    expect(parts.every((p) => p.length <= 50)).toBe(true);
    expect(parts.join(" ").split(" ")).toHaveLength(100);
  });
  it("splits paragraphs and the Hindi full stop, ignores empty input", () => {
    expect(chunkText("First line\nSecond line")).toEqual(["First line", "Second line"]);
    expect(chunkText("यह पहला वाक्य है। यह दूसरा है।", 20)).toEqual(["यह पहला वाक्य है।", "यह दूसरा है।"]);
    expect(chunkText("")).toEqual([]);
    expect(chunkText(null)).toEqual([]);
  });
});
