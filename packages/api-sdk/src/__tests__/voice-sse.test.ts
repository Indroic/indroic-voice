import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  consumeVoiceSseBuffer,
  isVoiceStreamEvent,
  parseVoiceSseBlock,
} from "../voice-sse.js";

describe("@indroic-voice/api-sdk voice SSE", () => {
  it("parses wire events and ignores the event: line", () => {
    const parsed = parseVoiceSseBlock(
      'event: token\ndata: {"type":"token","content":"Hola"}'
    );
    assert.deepEqual(parsed, { type: "token", content: "Hola" });
  });

  it("ignores heartbeat comments and malformed payloads", () => {
    assert.equal(parseVoiceSseBlock(": ping"), null);
    assert.equal(parseVoiceSseBlock("data: not-json"), null);
    assert.equal(parseVoiceSseBlock('data: {"type":"unknown"}'), null);
  });

  it("extracts complete blocks and keeps the incomplete tail", () => {
    const wire =
      'data: {"type":"status","message":"thinking"}\n\n' +
      'data: {"type":"token","content":"Ho';
    const { events, remainder } = consumeVoiceSseBuffer(wire);
    assert.equal(events.length, 1);
    assert.equal(events[0]?.type, "status");
    assert.ok(remainder.includes('"Ho'));

    const tail = parseVoiceSseBlock(`${remainder}la"}\n\n`);
    assert.deepEqual(tail, { type: "token", content: "Hola" });
  });

  it("narrows only well-formed voice events", () => {
    assert.equal(isVoiceStreamEvent({ type: "done", fullText: "ok" }), true);
    assert.equal(isVoiceStreamEvent({ type: "done" }), false);
  });
});
