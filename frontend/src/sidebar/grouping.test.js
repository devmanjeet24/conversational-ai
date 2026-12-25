import { describe, expect, it } from "vitest";
import { dayGroup, groupConversations, groupLabelOf, matchRanges, parseDate, softRanges, splitByRanges, timeLabel } from "./grouping.js";
import { toneIndex } from "../ui/avatarTone.js";

// Wednesday 2026-12-09, 15:00 local
const NOW = new Date(2026, 11, 9, 15, 0, 0);
const at = (days, h = 10) => new Date(2026, 11, 9 - days, h, 0, 0).toISOString();

describe("dayGroup", () => {
  it("splits by calendar day, not by 24 hour windows", () => {
    expect(dayGroup(new Date(2026, 11, 9, 0, 5), NOW)).toBe("today");
    expect(dayGroup(new Date(2026, 11, 8, 23, 55), NOW)).toBe("yesterday");
    expect(dayGroup(new Date(2026, 11, 7, 12), NOW)).toBe("week");
    expect(dayGroup(new Date(2026, 11, 2, 12), NOW)).toBe("week"); // 7 days ago
    expect(dayGroup(new Date(2026, 11, 1, 12), NOW)).toBe("older"); // 8 days ago
  });
  it("treats a time slightly in the future as today", () => {
    expect(dayGroup(new Date(2026, 11, 10, 9), NOW)).toBe("today");
  });
});

describe("parseDate", () => {
  it("reads naive timestamps as UTC and keeps explicit offsets", () => {
    expect(parseDate("2026-12-09T10:00:00").toISOString()).toBe("2026-12-09T10:00:00.000Z");
    expect(parseDate("2026-12-09T10:00:00+00:00").toISOString()).toBe("2026-12-09T10:00:00.000Z");
    expect(parseDate("2026-12-09T10:00:00+05:30").toISOString()).toBe("2026-12-09T04:30:00.000Z");
    expect(Number.isNaN(parseDate(null).getTime())).toBe(true);
  });
});

describe("groupConversations", () => {
  const items = [
    { id: "a", is_pinned: false, updated_at: at(0, 9) },
    { id: "b", is_pinned: true, updated_at: at(20) },
    { id: "c", is_pinned: false, updated_at: at(1) },
    { id: "d", is_pinned: false, updated_at: at(0, 13) },
    { id: "e", is_pinned: false, updated_at: at(30) },
    { id: "f", is_pinned: false, updated_at: at(4) },
  ];
  it("orders groups Pinned, Today, Yesterday, Previous 7 days, Older and sorts each by recency", () => {
    const g = groupConversations(items, { now: NOW });
    expect(g.map((x) => x.label)).toEqual(["Pinned", "Today", "Yesterday", "Previous 7 days", "Older"]);
    expect(g[1].items.map((x) => x.id)).toEqual(["d", "a"]);
  });
  it("leaves out empty groups", () => {
    expect(groupConversations([items[0]], { now: NOW }).map((x) => x.id)).toEqual(["today"]);
    expect(groupConversations([], { now: NOW })).toEqual([]);
  });
  it("skips the Pinned group when asked (Archived view)", () => {
    const g = groupConversations(items, { now: NOW, pinned: false });
    expect(g.some((x) => x.id === "pinned")).toBe(false);
    expect(g.find((x) => x.id === "older").items.map((x) => x.id)).toEqual(["b", "e"]);
  });
});

describe("labels", () => {
  it("timeLabel gives a clock time today, then a day name, then a date", () => {
    expect(timeLabel(at(0, 9), NOW)).toMatch(/\d/);
    expect(timeLabel(at(1), NOW)).toBe("Yesterday");
    expect(timeLabel(at(40), NOW)).toMatch(/\d/);
  });
  it("groupLabelOf names the list a chat is in", () => {
    expect(groupLabelOf({ is_archived: true, updated_at: at(0) }, NOW)).toBe("Archived");
    expect(groupLabelOf({ is_pinned: true, updated_at: at(0) }, NOW)).toBe("Pinned");
    expect(groupLabelOf({ updated_at: at(0) }, NOW)).toBe("Today");
  });
});

describe("matchRanges / splitByRanges", () => {
  it("finds every occurrence, case-insensitively", () => {
    expect(matchRanges("Goa trip to goa", "goa")).toEqual([[0, 3], [12, 15]]);
  });
  it("needs every word and merges overlaps", () => {
    expect(matchRanges("Plan the Goa trip", "trip goa")).toEqual([[9, 12], [13, 17]]);
    expect(matchRanges("Plan the Goa trip", "trip paris")).toBeNull();
    expect(matchRanges("abcd", "ab bc")).toEqual([[0, 3]]);
  });
  it("returns no ranges for an empty query", () => {
    expect(matchRanges("anything", "  ")).toEqual([]);
  });
  it("splits text into plain and matched pieces", () => {
    expect(splitByRanges("Goa trip", [[0, 3]])).toEqual([{ text: "Goa", match: true }, { text: " trip", match: false }]);
    expect(splitByRanges("abc", [])).toEqual([{ text: "abc", match: false }]);
  });
});

describe("toneIndex", () => {
  it("is stable, case-insensitive and always 1..6", () => {
    expect(toneIndex("Manjeet")).toBe(toneIndex("manjeet "));
    for (const n of ["", "A", "Priya", "Rohan K", "😀", "x".repeat(200)]) {
      const t = toneIndex(n);
      expect(t).toBeGreaterThanOrEqual(1);
      expect(t).toBeLessThanOrEqual(6);
    }
  });
  it("spreads different names over several tones", () => {
    const tones = new Set(["Priya", "Rohan", "Ananya", "Vikram", "Meera", "Arjun", "Sara", "Dev"].map(toneIndex));
    expect(tones.size).toBeGreaterThanOrEqual(3);
  });
});


describe("softRanges", () => {
  it("marks every word that is present and ignores the ones that are not", () => {
    expect(softRanges("Alice leads Project Falcon", "falcon alice banana")).toEqual([[0, 5], [20, 26]]);
  });
  it("is case-insensitive, merges overlaps and never returns null", () => {
    expect(softRanges("aaaa", "aa a")).toEqual([[0, 4]]);
    expect(softRanges("nothing here", "zzz")).toEqual([]);
    expect(softRanges("text", "")).toEqual([]);
  });
});
