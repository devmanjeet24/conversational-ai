import { describe, expect, it } from "vitest";
import { bucketIndex, bucketOf, buildGraph, changedSentences, groupEntities, nodeRadius, splitSentences, timeAgo, timeAgoLong } from "./helpers.js";
import rehypeEntities from "../messages/rehypeEntities.js";

const NOW = Date.parse("2026-03-10T12:00:00Z");

describe("bucketOf", () => {
  it("maps free-form types onto the five colour slots", () => {
    expect(bucketOf("person")).toBe("person");
    expect(bucketOf("People")).toBe("person");
    expect(bucketOf("city")).toBe("place");
    expect(bucketOf("Organization")).toBe("organisation");
    expect(bucketOf("company")).toBe("organisation");
    expect(bucketOf("date")).toBe("event");
    expect(bucketOf("technology")).toBe("concept");
    expect(bucketOf("project")).toBe("concept");
    expect(bucketOf(undefined)).toBe("concept");
  });
  it("gives each bucket its --ent-N index", () => {
    expect([bucketIndex("person"), bucketIndex("place"), bucketIndex("org"), bucketIndex("tool"), bucketIndex("event")]).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("timeAgo", () => {
  it("is short for the entity rows", () => {
    expect(timeAgo("2026-03-10T11:59:50Z", NOW)).toBe("just now");
    expect(timeAgo("2026-03-10T11:57:00Z", NOW)).toBe("3m ago");
    expect(timeAgo("2026-03-10T09:00:00Z", NOW)).toBe("3h ago");
    expect(timeAgo("2026-03-08T12:00:00Z", NOW)).toBe("2d ago");
  });
  it("treats a timestamp without a zone as UTC (the backend sends it that way)", () => {
    expect(timeAgo("2026-03-10T11:57:00", NOW)).toBe("3m ago");
  });
  it("is longer for the summary meta row", () => {
    expect(timeAgoLong("2026-03-10T11:58:00Z", NOW)).toBe("2 min ago");
  });
  it("is empty for rubbish", () => {
    expect(timeAgo("nope", NOW)).toBe("");
    expect(timeAgo(null, NOW)).toBe("");
  });
});

describe("groupEntities", () => {
  it("groups by type A-Z and puts the newest first", () => {
    const g = groupEntities([
      { id: 1, name: "a", entity_type: "Tool", last_updated: "2026-03-01T00:00:00Z" },
      { id: 2, name: "b", entity_type: "person", last_updated: "2026-03-02T00:00:00Z" },
      { id: 3, name: "c", entity_type: "tool", last_updated: "2026-03-05T00:00:00Z" },
    ]);
    expect(g.map((x) => x.type)).toEqual(["person", "tool"]);
    expect(g[1].items.map((e) => e.id)).toEqual([3, 1]);
  });
});

describe("buildGraph", () => {
  const entities = [{ id: 9, name: "Priya", entity_type: "person", description: "Friend" }];
  const graph = { nodes: [{ id: "Priya", label: "Priya", type: "subject" }, { id: "Goa", label: "Goa", type: "object" }], links: [{ source: "Priya", target: "Goa", label: "visits" }] };
  it("takes a node's type from the entity with the same name (case-insensitive)", () => {
    const g = buildGraph(graph, entities);
    expect(g.nodes[0]).toMatchObject({ type: "person", bucket: "person", description: "Friend", entityId: 9, degree: 1 });
    expect(g.nodes[1]).toMatchObject({ type: "other", bucket: "concept", degree: 1 });
  });
  it("copies the links", () => {
    expect(buildGraph(graph, entities).links).toEqual([{ source: "Priya", target: "Goa", label: "visits" }]);
  });
});

describe("nodeRadius", () => {
  it("grows with degree between 5 and 12", () => {
    expect(nodeRadius(0)).toBe(5);
    expect(nodeRadius(2)).toBe(8);
    expect(nodeRadius(50)).toBe(12);
  });
});

describe("summary sentences", () => {
  it("splits on sentence ends", () => {
    expect(splitSentences("One. Two! Three?").map((s) => s.trim())).toEqual(["One.", "Two!", "Three?"]);
  });
  it("finds the sentences that are new", () => {
    const prev = "Priya plans a trip. She likes Goa.";
    const next = "Priya plans a trip. She likes Goa. The budget is 50k.";
    expect([...changedSentences(prev, next)]).toEqual([2]);
  });
  it("marks nothing when the text is the same", () => {
    expect(changedSentences("A. B.", "A. B.").size).toBe(0);
  });
});

describe("rehypeEntities", () => {
  const run = (tree, names) => {
    rehypeEntities({ names })(tree);
    return tree;
  };
  const para = (...kids) => ({ type: "root", children: [{ type: "element", tagName: "p", properties: {}, children: kids }] });
  it("wraps known names (case-insensitive, whole words only)", () => {
    const t = run(para({ type: "text", value: "I met priya in Goa. Priyanka too." }), "priya\u0001goa");
    const kids = t.children[0].children;
    const refs = kids.filter((k) => k.type === "element");
    expect(refs.map((r) => r.properties["data-ent"])).toEqual(["priya", "goa"]);
    expect(kids.map((k) => (k.type === "text" ? k.value : k.children[0].value)).join("")).toBe("I met priya in Goa. Priyanka too.");
  });
  it("leaves code and links alone", () => {
    const t = run(para({ type: "element", tagName: "code", properties: {}, children: [{ type: "text", value: "Priya" }] }, { type: "element", tagName: "a", properties: {}, children: [{ type: "text", value: "Priya" }] }), "priya");
    expect(JSON.stringify(t)).not.toContain("ent-ref");
  });
  it("does nothing without names", () => {
    const t = run(para({ type: "text", value: "Priya" }), "");
    expect(t.children[0].children).toHaveLength(1);
  });
  it("prefers the longer name", () => {
    const t = run(para({ type: "text", value: "I love New York." }), "new york\u0001new");
    expect(t.children[0].children.filter((k) => k.type === "element").map((r) => r.properties["data-ent"])).toEqual(["new york"]);
  });
});
