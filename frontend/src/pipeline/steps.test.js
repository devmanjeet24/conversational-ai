import { describe, expect, it } from "vitest";
import { applyStage, detailLine, stepStates, STEPS } from "./steps.js";
import { ICON_NAMES } from "../ui/Icon.jsx";

const run = (names) => names.reduce((s, n) => applyStage(s, { name: n, detail: `${n} detail` }), {});
const states = (stages) => stepStates(stages).map((s) => s.state);

describe("pipeline steps", () => {
  it("has the six steps in the order of the answer", () => {
    expect(STEPS.map((s) => s.name)).toEqual(["message", "context", "lookup", "reason", "stream", "remember"]);
  });
  it("only uses icons that exist (a missing icon draws an empty circle)", () => {
    for (const s of STEPS) expect(ICON_NAMES, s.icon).toContain(s.icon);
  });
  it("starts with the first step in progress", () => {
    expect(states({})).toEqual(["active", "todo", "todo", "todo", "todo", "todo"]);
  });
  it("moves on as each step is reported", () => {
    expect(states(run(["message", "context"]))).toEqual(["done", "done", "active", "todo", "todo", "todo"]);
    expect(states(run(["message", "context", "lookup", "reason"]))).toEqual(["done", "done", "done", "done", "active", "todo"]);
  });
  it("finishes with every step done", () => {
    expect(states(run(["message", "context", "lookup", "reason", "stream", "remember"]))).toEqual(Array(6).fill("done"));
  });
  it("shows a step that failed, and ignores unknown names and bad events", () => {
    const s = applyStage(run(["message", "context", "lookup", "reason", "stream"]), { name: "remember", detail: "x", ok: false });
    expect(states(s)[5]).toBe("failed");
    const same = run(["message"]);
    expect(applyStage(same, { name: "teleport", detail: "x" })).toBe(same);
    expect(applyStage(same, null)).toBe(same);
  });
  it("cuts a very long detail", () => {
    expect(applyStage({}, { name: "message", detail: "a".repeat(500) }).message.detail).toHaveLength(200);
  });
  it("writes the line under the row", () => {
    const mid = stepStates(run(["message", "context"]));
    expect(detailLine(mid)).toBe("Lookup…");
    expect(detailLine(mid, "context")).toBe("Context: context detail");
    expect(detailLine(mid, "stream")).toBe("Lookup…"); // a step that is not finished cannot be picked
    const end = stepStates(run(["message", "context", "lookup", "reason", "stream", "remember"]));
    expect(detailLine(end)).toBe("Remember: remember detail");
  });
});

import { applyTool, detailLine as dl, toolLabel, stepStates as ss } from "./steps.js";
describe("tool event", () => {
  it("start means a tool is in use, done clears it, junk is ignored", () => {
    expect(applyTool({ name: "calculator", status: "start" })).toEqual({ name: "calculator" });
    expect(applyTool({ name: "calculator", status: "done", ok: true })).toBeNull();
    expect(applyTool(null)).toBeNull();
    expect(applyTool({ status: "start" })).toBeNull();
  });
  it("friendly names, unknown names stay readable", () => {
    expect(toolLabel("get_current_datetime")).toBe("date and time");
    expect(toolLabel("some_new_tool")).toBe("some new tool");
  });
  it("the line says Using … while a tool runs", () => {
    expect(dl(ss({}), null, { name: "calculator" })).toBe("Using calculator…");
    expect(dl(ss({}), null, null)).toBe("Message…");
  });
});
