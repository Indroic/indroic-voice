import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import {
  API_ROUTES,
  AssistantTurnRequestSchema,
  ConnectionTestResponseSchema,
  HealthResponseSchema,
  formatSseEvent,
  type SseEvent,
} from "@indroic-voice/shared";
import { verifyBearerToken } from "./auth.js";
import {
  streamFromHermes,
  type HermesBridgeConfig,
  type UpstreamMode,
} from "./hermes-bridge.js";

export interface ApiServerConfig {
  host: string;
  port: number;
  apiToken: string;
  maxBodyBytes: number;
  hermes: HermesBridgeConfig;
}

export function loadConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ApiServerConfig {
  const rawMode = (env.HERMES_UPSTREAM_MODE ?? "mock").trim().toLowerCase();
  const mode: UpstreamMode =
    rawMode === "command" || rawMode === "http" ? rawMode : "mock";

  return {
    host: (env.HOST ?? "127.0.0.1").trim(),
    port: Number.parseInt(env.PORT ?? "8787", 10) || 8787,
    apiToken: (env.INDROIC_API_TOKEN ?? "").trim(),
    maxBodyBytes: Number.parseInt(env.MAX_BODY_BYTES ?? "12582912", 10) || 12_582_912,
    hermes: {
      mode,
      cliBin: (env.HERMES_CLI_BIN ?? "hermes").trim(),
      cliArgs: (env.HERMES_CLI_ARGS ?? "--output-format,text")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      workspaceDir: (env.HERMES_WORKSPACE_DIR ?? "").trim(),
      upstreamUrl: (env.HERMES_UPSTREAM_URL ?? "").trim(),
      upstreamToken: (env.HERMES_UPSTREAM_TOKEN ?? "").trim(),
      timeoutMs: Number.parseInt(env.HERMES_TIMEOUT_MS ?? "120000", 10) || 120_000,
    },
  };
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage, maxBytes: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw) as unknown;
}

export function createApiServer(config: ApiServerConfig): Server {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const method = (req.method ?? "GET").toUpperCase();

    // CORS headers for optional desktop/web dev clients
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "authorization, content-type");
    res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");

    if (method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (method === "GET" && url.pathname === API_ROUTES.health) {
      const payload = HealthResponseSchema.parse({
        status: "ok",
        service: "indroic-voice-api",
        version: "0.1.0",
        timestamp: new Date().toISOString(),
      });
      sendJson(res, 200, payload);
      return;
    }

    if (
      method === "POST" &&
      (url.pathname === API_ROUTES.testConnection ||
        url.pathname === API_ROUTES.assistantStream)
    ) {
      if (!verifyBearerToken(req, config.apiToken)) {
        sendJson(res, 401, {
          error: "UNAUTHORIZED",
          message: "Bearer token inválido o ausente.",
        });
        return;
      }

      if (url.pathname === API_ROUTES.testConnection) {
        const started = Date.now();
        const payload = ConnectionTestResponseSchema.parse({
          ok: true,
          authenticated: true,
          upstreamMode: config.hermes.mode,
          latencyMs: Date.now() - started,
          serverTime: new Date().toISOString(),
        });
        sendJson(res, 200, payload);
        return;
      }

      // POST /v1/assistant/stream
      let rawBody: unknown;
      try {
        rawBody = await readJsonBody(req, config.maxBodyBytes);
      } catch (err) {
        if (err instanceof Error && err.message === "PAYLOAD_TOO_LARGE") {
          sendJson(res, 413, {
            error: "PAYLOAD_TOO_LARGE",
            message: "El cuerpo excede el límite configurado.",
          });
          return;
        }
        sendJson(res, 400, {
          error: "INVALID_JSON",
          message: "El cuerpo de la petición no es JSON válido.",
        });
        return;
      }

      const parsed = AssistantTurnRequestSchema.safeParse(rawBody);
      if (!parsed.success) {
        sendJson(res, 400, {
          error: "VALIDATION_ERROR",
          message: "Payload inválido.",
          issues: parsed.error.issues,
        });
        return;
      }

      const sessionId = parsed.data.sessionId ?? randomUUID();
      const startedAt = Date.now();
      const abortController = new AbortController();
      req.on("close", () => abortController.abort());

      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });

      const writeEvent = (event: SseEvent) => {
        if (!res.writableEnded) {
          res.write(formatSseEvent(event));
        }
      };

      writeEvent({ type: "session", sessionId });
      writeEvent({ type: "status", stage: "receiving" });
      if (parsed.data.transcript) {
        writeEvent({ type: "transcript", text: parsed.data.transcript });
      }

      try {
        const fullText = await streamFromHermes(
          parsed.data,
          sessionId,
          config.hermes,
          writeEvent,
          abortController.signal
        );
        writeEvent({
          type: "done",
          sessionId,
          fullText,
          durationMs: Date.now() - startedAt,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Error inesperado procesando la consulta.";
        writeEvent({
          type: "error",
          code: "UPSTREAM_ERROR",
          message,
        });
      } finally {
        if (!res.writableEnded) {
          res.end();
        }
      }
      return;
    }

    sendJson(res, 404, { error: "NOT_FOUND", message: "Ruta no encontrada." });
  });
}
