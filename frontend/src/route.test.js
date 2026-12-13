import { describe, expect, it } from "vitest";
import { parseRoute, pathFor } from "./route.js";

describe("parseRoute", () => {
  it("knows the three screens", () => {
    expect(parseRoute("/")).toEqual({ kind: "home" });
    expect(parseRoute("")).toEqual({ kind: "home" });
    expect(parseRoute("/settings")).toEqual({ kind: "settings" });
    expect(parseRoute("/c/3f2a9c1e-77aa-4b1d-9e0e-1c2d3e4f5a6b")).toEqual({ kind: "chat", id: "3f2a9c1e-77aa-4b1d-9e0e-1c2d3e4f5a6b" });
  });
  it("knows the password recovery screens", () => {
    expect(parseRoute("/forgot-password")).toEqual({ kind: "forgot" });
    expect(parseRoute("/reset-password/")).toEqual({ kind: "reset" });
    expect(parseRoute("/reset-password/x").kind).toBe("notfound");
  });
  it("knows the email confirmation link", () => {
    expect(parseRoute("/verify-email")).toEqual({ kind: "verify" });
    expect(parseRoute("/verify-email/")).toEqual({ kind: "verify" });
  });
  it("knows a shared chat link", () => {
    expect(parseRoute("/s/Abc123_-xyzAbc123_-xyz")).toEqual({ kind: "shared", token: "Abc123_-xyzAbc123_-xyz" });
    for (const p of ["/s", "/s/", "/s/short", "/s/has space here!!", "/s/" + "x".repeat(65), "/s/abcdefghijklmnop/extra"]) expect(parseRoute(p).kind, p).toBe("notfound");
  });
  it("ignores a trailing slash", () => {
    expect(parseRoute("/settings/")).toEqual({ kind: "settings" });
    expect(parseRoute("/c/abc/")).toEqual({ kind: "chat", id: "abc" });
  });
  it("treats everything else as not found", () => {
    for (const p of ["/c", "/c/", "/c/a/b", "/chat/abc", "/settings/profile", "/nope", "/c/has space", "/c/<script>", "/c/" + "x".repeat(65)]) {
      expect(parseRoute(p).kind, p).toBe("notfound");
    }
  });
});

describe("pathFor", () => {
  it("builds the address for the open screen", () => {
    expect(pathFor({})).toBe("/");
    expect(pathFor({ chatId: "abc" })).toBe("/c/abc");
    expect(pathFor({ settingsOpen: true, chatId: "abc" })).toBe("/settings");
    expect(pathFor({ settingsOpen: true })).toBe("/settings");
  });
  it("round-trips with parseRoute", () => {
    expect(parseRoute(pathFor({ chatId: "abc-123_X" }))).toEqual({ kind: "chat", id: "abc-123_X" });
  });
});
