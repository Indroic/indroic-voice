import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { consumeSseBuffer } from "@indroic-voice/shared";
import { createApiServer, loadConfigFromEnv } from "../server.js";

describe("@indroic-voice/api HTTP + SSE bridge", () => {
  let server: Server;
  let baseUrl = "";
  const token = "test-secret-bearer-token";

  before(async () => {
    const cfg = loadConfigFromEnv({
      INDROIC_API_TOKEN: token,
      HERMES_UPSTREAM_MODE: "mock",
    });
    server = createApiServer(cfg);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("responds on /health without authentication", async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { status: string };
    assert.equal(body.status, "ok");
  });

  it("rejects unauthorized requests with 401", async () => {
    const res = await fetch(`${baseUrl}/v1/assistant/test`, { method: "POST" });
    assert.equal(res.status, 401);
  });

  it("streams validated SSE events on /v1/assistant/stream", async () => {
    const res = await fetch(`${baseUrl}/v1/assistant/stream`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        transcript: "Hola Indroic, prueba de streaming",
        platform: "android",
      }),
    });

    assert.equal(res.status, 200);
    assert.ok(res.headers.get("content-type")?.includes("text/event-stream"));
    const raw = await res.text();
    const { events } = consumeSseBuffer(raw);

    assert.ok(events.some((e) => e.type === "session"));
    assert.ok(events.some((e) => e.type === "delta"));
    const done = events.find((e) => e.type === "done");
    assert.ok(done && done.type === "done");
    assert.ok(done.fullText.includes("prueba de streaming"));
  });
});
