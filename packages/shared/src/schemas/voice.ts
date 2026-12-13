import { z } from "zod";
import { ClientPlatformSchema } from "./config.js";

export const WakeWordVerifiedEventSchema = z.object({
  keyword: z.string().min(1),
  similarity: z.number().min(-1).max(1),
  threshold: z.number().min(0).max(1),
  timestampMs: z.number().int().nonnegative(),
});
export type WakeWordVerifiedEvent = z.infer<typeof WakeWordVerifiedEventSchema>;

/**
 * Diagnóstico local: una wake word fue detectada pero la similitud del locutor quedó por
 * debajo del umbral. Nunca abre el overlay; /enroll lo usa para calibrar el umbral en vivo.
 */
export const WakeWordRejectedEventSchema = WakeWordVerifiedEventSchema;
export type WakeWordRejectedEvent = z.infer<typeof WakeWordRejectedEventSchema>;

export const AudioLevelEventSchema = z.object({
  /** Normalized amplitude level between 0.0 and 1.0 */
  level: z.number().min(0).max(1),
  /** Decibels relative to full scale (e.g. -60 to 0 dBFS) */
  dbfs: z.number().max(0),
  timestampMs: z.number().int().nonnegative(),
});
export type AudioLevelEvent = z.infer<typeof AudioLevelEventSchema>;

export const EnrollSampleResultSchema = z.object({
  sampleCount: z.number().int().nonnegative(),
  embeddingDim: z.number().int().positive(),
  durationMs: z.number().nonnegative(),
});
export type EnrollSampleResult = z.infer<typeof EnrollSampleResultSchema>;

export const VoiceProfileResultSchema = z.object({
  profilePath: z.string().min(1),
  sampleCount: z.number().int().positive(),
  embeddingDim: z.number().int().positive(),
  savedAtMs: z.number().int().nonnegative(),
});
export type VoiceProfileResult = z.infer<typeof VoiceProfileResultSchema>;

export const VoiceEngineStatusSchema = z.object({
  running: z.boolean(),
  hasOwnerProfile: z.boolean(),
  similarityThreshold: z.number().min(0).max(1),
  pendingSamples: z.number().int().nonnegative(),
  sherpaReady: z.boolean(),
  abi: z.string(),
});
export type VoiceEngineStatus = z.infer<typeof VoiceEngineStatusSchema>;

export const AssistantAudioPayloadSchema = z.object({
  mimeType: z.enum(["audio/wav", "audio/ogg", "audio/mpeg", "audio/mp4"]),
  base64: z.string().min(1),
  sampleRateHz: z.number().int().positive().optional(),
});
export type AssistantAudioPayload = z.infer<typeof AssistantAudioPayloadSchema>;

export const AssistantTurnRequestSchema = z
  .object({
    transcript: z.string().trim().min(1).max(8000).optional(),
    audio: AssistantAudioPayloadSchema.optional(),
    sessionId: z.string().trim().min(1).max(128).optional(),
    platform: ClientPlatformSchema.default("android"),
    wakeWordSimilarity: z.number().min(-1).max(1).optional(),
    locale: z.string().trim().min(2).max(16).default("es-ES"),
  })
  .refine(
    (data) => Boolean(data.transcript || data.audio),
    "Debes enviar 'transcript' o 'audio' en la consulta."
  );

export type AssistantTurnRequest = z.infer<typeof AssistantTurnRequestSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  version: z.string(),
  timestamp: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ConnectionTestResponseSchema = z.object({
  ok: z.literal(true),
  authenticated: z.literal(true),
  upstreamMode: z.enum(["command", "http", "mock"]),
  latencyMs: z.number().nonnegative(),
  serverTime: z.string(),
});
export type ConnectionTestResponse = z.infer<typeof ConnectionTestResponseSchema>;
