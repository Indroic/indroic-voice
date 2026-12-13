import {
  DEFAULT_SIMILARITY_THRESHOLD,
  DEFAULT_TTS_LANGUAGE,
  DEFAULT_WAKE_WORD,
  MAX_SIMILARITY_THRESHOLD,
  MIN_SIMILARITY_THRESHOLD,
} from "./constants.js";

export interface ClientSettings {
  serverUrl: string;
  similarityThreshold: number;
  ttsEnabled: boolean;
  ttsLanguage: string;
  continuousListeningEnabled: boolean;
  wakeWord: string;
  bargeInEnabled: boolean;
  manualBearerToken: string;
}

export const DEFAULT_CLIENT_SETTINGS: ClientSettings = {
  serverUrl: "",
  similarityThreshold: DEFAULT_SIMILARITY_THRESHOLD,
  ttsEnabled: true,
  ttsLanguage: DEFAULT_TTS_LANGUAGE,
  continuousListeningEnabled: false,
  wakeWord: DEFAULT_WAKE_WORD,
  bargeInEnabled: true,
  manualBearerToken: "",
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
  const wakeWord =
    input.wakeWord?.trim() || DEFAULT_CLIENT_SETTINGS.wakeWord;
  const manualBearerToken = input.manualBearerToken?.trim() ?? "";

  return {
    serverUrl: isValidServerUrl(serverUrl) ? serverUrl : "",
    similarityThreshold: clampSimilarityThreshold(
      input.similarityThreshold ?? DEFAULT_CLIENT_SETTINGS.similarityThreshold
    ),
    ttsEnabled: input.ttsEnabled ?? DEFAULT_CLIENT_SETTINGS.ttsEnabled,
    ttsLanguage,
    continuousListeningEnabled:
      input.continuousListeningEnabled ??
      DEFAULT_CLIENT_SETTINGS.continuousListeningEnabled,
    wakeWord,
    bargeInEnabled:
      input.bargeInEnabled ?? DEFAULT_CLIENT_SETTINGS.bargeInEnabled,
    manualBearerToken,
  };
}
