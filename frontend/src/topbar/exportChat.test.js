import { describe, expect, it } from "vitest";
import { ENTITY_COLUMNS, FACT_COLUMNS, csvCell, renderMemory, toCsv } from "./exportChat.js";

describe("csvCell", () => {
  it("quotes cells with commas, quotes and line breaks", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a, b")).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(7)).toBe("7");
  });
  it("keeps a spreadsheet from running a cell as a formula", () => {
    for (const bad of ["=HYPERLINK(\"http://evil\")", "+1+1", "-2+3", "@SUM(A1)", "\tcmd", "\rcmd"]) {
      expect(csvCell(bad).replace(/^"/, "").startsWith("'"), bad).toBe(true);
    }
    expect(csvCell("a=b")).toBe("a=b"); // only the first character matters
  });
});

describe("toCsv", () => {
  it("writes a header, CRLF lines and a UTF-8 BOM", () => {
    const out = toCsv([{ subject: "Priya", relation: "works_at", object: "Acme, Pune", learned_at: "2026-01-01" }], FACT_COLUMNS);
    expect(out.startsWith("﻿")).toBe(true);
    expect(out.slice(1)).toBe('subject,relation,object,learned_at\r\nPriya,works_at,"Acme, Pune",2026-01-01\r\n');
  });
  it("counts versions for entities", () => {
    const out = toCsv([{ name: "Priya", type: "person", description: "d", mentions: 2, versions: [{}, {}], last_updated: "t" }], ENTITY_COLUMNS);
    expect(out.split("\r\n")[1]).toBe("Priya,person,d,2,2,t");
  });
});

describe("renderMemory", () => {
  const empty = { entities: [], facts: [], summary: { running: null, before_memory_switch: null } };
  it("returns null when there is nothing to export", () => {
    for (const id of ["mem-json", "mem-entities", "mem-facts"]) expect(renderMemory(empty, id)).toBe(null);
  });
  it("exports a summary alone as JSON, but not as a CSV", () => {
    const only = { ...empty, summary: { running: "We talked.", before_memory_switch: null } };
    expect(JSON.parse(renderMemory(only, "mem-json")).summary.running).toBe("We talked.");
    expect(renderMemory(only, "mem-facts")).toBe(null);
  });
});
