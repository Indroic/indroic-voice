export interface WakeWordVerifiedEvent {
  keyword: string;
  similarity: number;
  threshold: number;
  timestampMs: number;
}

export type WakeWordRejectedEvent = WakeWordVerifiedEvent;

export interface AudioLevelEvent {
  /** Normalized amplitude level between 0.0 and 1.0 */
  level: number;
  /** Decibels relative to full scale (e.g. -60 to 0 dBFS) */
  dbfs: number;
  timestampMs: number;
}

export interface EnrollSampleResult {
  sampleCount: number;
  embeddingDim: number;
  durationMs: number;
}

export interface VoiceProfileResult {
  profilePath: string;
  sampleCount: number;
  embeddingDim: number;
  savedAtMs: number;
}

export interface VoiceEngineStatus {
  running: boolean;
  hasOwnerProfile: boolean;
  similarityThreshold: number;
  pendingSamples: number;
  sherpaReady: boolean;
  abi: string;
}

export interface SpeechResultEvent {
  text: string;
  isFinal: boolean;
  timestampMs: number;
}

export interface SpeechErrorEvent {
  code: number;
  message: string;
  timestampMs: number;
}

export interface AssistTriggeredEvent {
  trigger: "assist";
  autoListen: boolean;
  timestampMs: number;
}
