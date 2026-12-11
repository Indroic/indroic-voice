import { z } from "zod";

export const SseSessionEventSchema = z.object({
  type: z.literal("session"),
  sessionId: z.string().min(1),
});

export const SseStatusEventSchema = z.object({
  type: z.literal("status"),
  stage: z.enum(["receiving", "transcribing", "thinking", "streaming"]),
  message: z.string().optional(),
});

export const SseTranscriptEventSchema = z.object({
  type: z.literal("transcript"),
  text: z.string(),
});

export const SseDeltaEventSchema = z.object({
  type: z.literal("delta"),
  text: z.string(),
});

export const SseDoneEventSchema = z.object({
  type: z.literal("done"),
  sessionId: z.string().min(1),
  fullText: z.string(),
  durationMs: z.number().nonnegative(),
});

export const SseErrorEventSchema = z.object({
  type: z.literal("error"),
  code: z.string().min(1),
  message: z.string().min(1),
});

export const SseEventSchema = z.discriminatedUnion("type", [
  SseSessionEventSchema,
  SseStatusEventSchema,
  SseTranscriptEventSchema,
  SseDeltaEventSchema,
  SseDoneEventSchema,
  SseErrorEventSchema,
]);

export type SseEvent = z.infer<typeof SseEventSchema>;
export type SseEventType = SseEvent["type"];

/** Format a validated SSE event into wire format (`event: ...\ndata: ...\n\n`). */
export function formatSseEvent(event: SseEvent): string {
  const validated = SseEventSchema.parse(event);
  return `event: ${validated.type}\ndata: ${JSON.stringify(validated)}\n\n`;
}

/** Parse a single raw SSE message block into a validated SseEvent (or null for comments/keepalives). */
export function parseSseBlock(rawBlock: string): SseEvent | null {
  const lines = rawBlock.split(/\r?\n/);
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(":")) {
      continue;
    }
    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0) {
    return null;
  }

  const payload = JSON.parse(dataLines.join("\n")) as unknown;
  return SseEventSchema.parse(payload);
}

/**
 * Incrementally extract complete SSE blocks from a rolling text buffer.
 * Returns parsed events and the remaining incomplete tail buffer.
 */
export function consumeSseBuffer(buffer: string): {
  events: SseEvent[];
  remainder: string;
} {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const parts = normalized.split("\n\n");
  const remainder = parts.pop() ?? "";
  const events: SseEvent[] = [];

  for (const block of parts) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const parsed = parseSseBlock(trimmed);
    if (parsed) {
      events.push(parsed);
    }
  }

  return { events, remainder };
}
