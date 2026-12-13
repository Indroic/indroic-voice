import {
  DEFAULT_SIMILARITY_THRESHOLD,
  DEFAULT_TTS_LANGUAGE,
  MAX_SIMILARITY_THRESHOLD,
  MIN_SIMILARITY_THRESHOLD,
} from "./constants.js";

export interface ClientSettings {
  serverUrl: string;
  similarityThreshold: number;
  ttsEnabled: boolean;
  ttsLanguage: string;
}

export const DEFAULT_CLIENT_SETTINGS: ClientSettings = {
  serverUrl: "",
  similarityThreshold: DEFAULT_SIMILARITY_THRESHOLD,
  ttsEnabled: true,
  ttsLanguage: DEFAULT_TTS_LANGUAGE,
};

export function isValidServerUrl(value: string): boolean {
  const trimmed = value.trim();
  return trimmed === "" || /^https?:\/\/.+/.test(trimmed);
}

export function clampSimilarityThreshold(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SIMILARITY_THRESHOLD;
  return Math.min(
    MAX_SIMILARITY_THRESHOLD,
    Math.max(MIN_SIMILARITY_THRESHOLD, value)
  );
}

export function normalizeClientSettings(
  input: Partial<ClientSettings>
): ClientSettings {
  const serverUrl = input.serverUrl?.trim() ?? DEFAULT_CLIENT_SETTINGS.serverUrl;
  const ttsLanguage =
    input.ttsLanguage?.trim() || DEFAULT_CLIENT_SETTINGS.ttsLanguage;

  return {
    serverUrl: isValidServerUrl(serverUrl) ? serverUrl : "",
    similarityThreshold: clampSimilarityThreshold(
      input.similarityThreshold ?? DEFAULT_CLIENT_SETTINGS.similarityThreshold
    ),
    ttsEnabled: input.ttsEnabled ?? DEFAULT_CLIENT_SETTINGS.ttsEnabled,
    ttsLanguage,
  };
}
