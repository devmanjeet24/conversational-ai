import { describe, expect, it } from "vitest";
import { firstNameOf, greetingFor, greetingWords, isBlankChat, previewText, recentChats, suggestionsFor } from "./helpers.js";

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
  it("capitalises the first name", () => {
    expect(firstNameOf("manjeet kumar")).toBe("Manjeet");
    expect(greetingWords("ada", at(9)).at(-1)).toEqual({ text: "Ada.", em: true });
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
  it("every suggestion has text and an icon that exists", async () => {
    const { ICON_NAMES } = await import("../ui/Icon.jsx");
    for (const id of ["general_assistant", "code_helper", "creative_writer", "business_analyst", "study_buddy", "nope"]) {
      for (const s of suggestionsFor(id)) {
        expect(s.text.length).toBeGreaterThan(3);
        expect(ICON_NAMES).toContain(s.icon);
      }
    }
  });
});

describe("previewText", () => {
  it("is one plain line, cut with an ellipsis", () => {
    expect(previewText("**Hello**\n\nworld `x`")).toBe("Hello world x");
    expect(previewText("a".repeat(200), 20)).toHaveLength(20);
    expect(previewText("a".repeat(200), 20).endsWith("…")).toBe(true);
    expect(previewText("```js\nlet a = 1\n```")).toBe("code");
    expect(previewText(null)).toBe("");
  });
});

describe("recentChats", () => {
  const c = (id, n, at, extra = {}) => ({ id, message_count: n, updated_at: at, is_archived: false, ...extra });
  it("skips empty and archived chats, newest first, at most `limit`", () => {
    const list = [c("a", 2, "2026-01-01", { title: "A" }), c("blank", 0, "2026-01-09", { title: "New Conversation" }), c("b", 5, "2026-01-05", { title: "B" }), c("old", 1, "2025-01-01", { is_archived: true, title: "Old" }), c("c", 1, "2026-01-03", { title: "C" }), c("named", 0, "2026-01-02", { title: "Renamed empty chat" })];
    expect(recentChats(list).map((x) => x.id)).toEqual(["b", "c", "a"]);
    expect(recentChats(list, 2).map((x) => x.id)).toEqual(["b", "c"]);
  });
  it("a blank chat has no messages and the default name", () => {
    expect(isBlankChat({ message_count: 0, title: "New Conversation" })).toBe(true);
    expect(isBlankChat({ message_count: 0, title: " new conversation " })).toBe(true);
    expect(isBlankChat({ message_count: 0, title: "Trip plan" })).toBe(false);
    expect(isBlankChat({ message_count: 2, title: "New Conversation" })).toBe(false);
  });
});
