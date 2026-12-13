import type {
  HealthHealthGetData,
  VoiceChatV1VoiceChatPostData,
  VoiceStreamEvent,
} from "./generated/types.gen.js";

/** Ruta autenticada del chat de voz; validada contra el contrato generado. */
export const VOICE_CHAT_PATH =
  "/v1/voice/chat" satisfies VoiceChatV1VoiceChatPostData["url"];

/** Liveness pública; validada contra el contrato generado. */
export const HEALTH_PATH = "/health" satisfies HealthHealthGetData["url"];

const VOICE_EVENT_TYPES = new Set([
  "token",
  "status",
  "done",
  "error",
] satisfies VoiceStreamEvent["type"][]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isVoiceStreamEvent(
  value: unknown
): value is VoiceStreamEvent {
  if (!isRecord(value)) return false;
  const type = value.type;
  if (typeof type !== "string" || !VOICE_EVENT_TYPES.has(type as never)) {
    return false;
  }
  switch (type) {
    case "token":
      return typeof value.content === "string";
    case "status":
    case "error":
      return typeof value.message === "string";
    case "done":
      return typeof value.fullText === "string";
    default:
      return false;
  }
}

/** Parse one raw SSE block. Returns `null` for comments, heartbeats or invalid payloads. */
export function parseVoiceSseBlock(
  rawBlock: string
): VoiceStreamEvent | null {
  const dataLines: string[] = [];

  for (const line of rawBlock.split(/\r?\n/)) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0) return null;

  try {
    const payload = JSON.parse(dataLines.join("\n")) as unknown;
    return isVoiceStreamEvent(payload) ? payload : null;
  } catch {
    return null;
  }
}

/** Incrementally extract complete SSE blocks from a rolling text buffer. */
export function consumeVoiceSseBuffer(buffer: string): {
  events: VoiceStreamEvent[];
  remainder: string;
} {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const parts = normalized.split("\n\n");
  const remainder = parts.pop() ?? "";
  const events: VoiceStreamEvent[] = [];

  for (const block of parts) {
    if (!block.trim()) continue;
    const parsed = parseVoiceSseBlock(block);
    if (parsed) events.push(parsed);
  }

  return { events, remainder };
}
