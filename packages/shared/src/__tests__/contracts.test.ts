import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CLIENT_SETTINGS,
  DEFAULT_SIMILARITY_THRESHOLD,
  MAX_SIMILARITY_THRESHOLD,
  MIN_SIMILARITY_THRESHOLD,
  normalizeClientSettings,
} from "../index.js";

describe("@indroic-voice/shared client settings", () => {
  it("uses safe defaults when no settings are provided", () => {
    const parsed = normalizeClientSettings({});
    assert.deepEqual(parsed, DEFAULT_CLIENT_SETTINGS);
    assert.equal(parsed.similarityThreshold, DEFAULT_SIMILARITY_THRESHOLD);
    assert.equal(parsed.ttsEnabled, true);
    assert.equal(parsed.serverUrl, "");
  });

  it("trims the server URL and keeps http(s) values", () => {
    const parsed = normalizeClientSettings({
      serverUrl: "  https://voice.example.com  ",
    });
    assert.equal(parsed.serverUrl, "https://voice.example.com");
  });

  it("discards invalid server URLs instead of persisting them", () => {
    const parsed = normalizeClientSettings({ serverUrl: "voice.example.com" });
    assert.equal(parsed.serverUrl, "");
  });

  it("clamps the biometric threshold to the supported range", () => {
    assert.equal(
      normalizeClientSettings({ similarityThreshold: 0.99 })
        .similarityThreshold,
      MAX_SIMILARITY_THRESHOLD
    );
    assert.equal(
      normalizeClientSettings({ similarityThreshold: 0.1 }).similarityThreshold,
      MIN_SIMILARITY_THRESHOLD
    );
  });
});
