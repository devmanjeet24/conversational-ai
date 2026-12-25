import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STREAM_CUT, streamMessage } from "./api.js";

// The server is a fake fetch that answers with exactly these events, then closes the connection
const serve = (...events) =>
  vi.stubGlobal("fetch", async () => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), { status: 200 }));
const run = (handlers = {}) => streamMessage("c1", "hi", handlers);

// (these tests run without a browser, so the storage api.js reads is a stand-in)
beforeEach(() => vi.stubGlobal("localStorage", { getItem: () => null }));
afterEach(() => vi.unstubAllGlobals());

describe("how a chat stream ends", () => {
  it("is fine when the server says done", async () => {
    serve({ type: "token", token: "a" }, { type: "done", data: {} });
    await expect(run()).resolves.toBeUndefined();
  });

  it("passes the server's error on, without adding its own", async () => {
    serve({ type: "error", error: "Could not prepare the answer (Context step). Please try again." });
    const onError = vi.fn();
    await run({ onError });
    expect(onError).toHaveBeenCalledWith("Could not prepare the answer (Context step). Please try again.");
  });

  it("is a failure when it just stops, even after some words", async () => {
    serve({ type: "stage", name: "message" }, { type: "token", token: "Half an" });
    await expect(run()).rejects.toMatchObject({ message: STREAM_CUT, cut: true });
  });

  it("is a failure when nothing arrives at all", async () => {
    serve();
    await expect(run()).rejects.toThrow(STREAM_CUT);
  });
});
