import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AssistantTurnRequestSchema,
  ClientSettingsSchema,
  DEFAULT_SIMILARITY_THRESHOLD,
  consumeSseBuffer,
  formatSseEvent,
  parseSseBlock,
} from "../index.js";

describe("@indroic-voice/shared contracts", () => {
  it("validates default client settings", () => {
    const parsed = ClientSettingsSchema.parse({});
    assert.equal(parsed.similarityThreshold, DEFAULT_SIMILARITY_THRESHOLD);
    assert.equal(parsed.ttsEnabled, true);
    assert.equal(parsed.serverUrl, "");
  });

  it("requires either transcript or audio in AssistantTurnRequest", () => {
    assert.throws(() => AssistantTurnRequestSchema.parse({ platform: "android" }));
    const ok = AssistantTurnRequestSchema.parse({
      transcript: "Hola Indroic",
      platform: "android",
    });
    assert.equal(ok.transcript, "Hola Indroic");
  });

  it("round-trips SSE events and incremental buffers", () => {
    const wire =
      formatSseEvent({ type: "session", sessionId: "sess-1" }) +
      formatSseEvent({ type: "delta", text: "Hola " }) +
      "event: delta\ndata: {\"type\":\"delta\",\"text\":\"parcial";

    const { events, remainder } = consumeSseBuffer(wire);
    assert.equal(events.length, 2);
    assert.equal(events[0]?.type, "session");
    assert.equal(events[1]?.type, "delta");
    assert.ok(remainder.includes("parcial"));

    const tail = parseSseBlock(remainder + "\"}\n\n");
    assert.deepEqual(tail, { type: "delta", text: "parcial" });
  });
});
