import * as SecureStore from "expo-secure-store";
import {
  DEFAULT_CLIENT_SETTINGS,
  normalizeClientSettings,
  type ClientSettings,
} from "@indroic-voice/shared";

const STORAGE_KEYS = {
  serverUrl: "indroic.voice.server_url",
  similarityThreshold: "indroic.voice.similarity_threshold",
  ttsEnabled: "indroic.voice.tts_enabled",
  ttsLanguage: "indroic.voice.tts_language",
  continuousListeningEnabled: "indroic.voice.continuous_listening",
  wakeWord: "indroic.voice.wake_word",
  bargeInEnabled: "indroic.voice.barge_in",
  manualBearerToken: "indroic.voice.manual_bearer_token",
} as const;

export async function loadClientSettings(): Promise<ClientSettings> {
  const [
    serverUrl,
    rawThreshold,
    rawTts,
    ttsLanguage,
    rawContinuous,
    wakeWord,
    rawBargeIn,
    manualBearerToken,
  ] = await Promise.all([
    SecureStore.getItemAsync(STORAGE_KEYS.serverUrl),
    SecureStore.getItemAsync(STORAGE_KEYS.similarityThreshold),
    SecureStore.getItemAsync(STORAGE_KEYS.ttsEnabled),
    SecureStore.getItemAsync(STORAGE_KEYS.ttsLanguage),
    SecureStore.getItemAsync(STORAGE_KEYS.continuousListeningEnabled),
    SecureStore.getItemAsync(STORAGE_KEYS.wakeWord),
    SecureStore.getItemAsync(STORAGE_KEYS.bargeInEnabled),
    SecureStore.getItemAsync(STORAGE_KEYS.manualBearerToken),
  ]);

  const parsedThreshold =
    rawThreshold !== null ? Number.parseFloat(rawThreshold) : undefined;

  return normalizeClientSettings({
    serverUrl: serverUrl ?? DEFAULT_CLIENT_SETTINGS.serverUrl,
    similarityThreshold:
      parsedThreshold !== undefined && !Number.isNaN(parsedThreshold)
        ? parsedThreshold
        : DEFAULT_CLIENT_SETTINGS.similarityThreshold,
    ttsEnabled:
      rawTts !== null ? rawTts === "true" : DEFAULT_CLIENT_SETTINGS.ttsEnabled,
    ttsLanguage: ttsLanguage ?? DEFAULT_CLIENT_SETTINGS.ttsLanguage,
    continuousListeningEnabled:
      rawContinuous !== null
        ? rawContinuous === "true"
        : DEFAULT_CLIENT_SETTINGS.continuousListeningEnabled,
    wakeWord: wakeWord ?? DEFAULT_CLIENT_SETTINGS.wakeWord,
    bargeInEnabled:
      rawBargeIn !== null
        ? rawBargeIn === "true"
        : DEFAULT_CLIENT_SETTINGS.bargeInEnabled,
    manualBearerToken:
      manualBearerToken ?? DEFAULT_CLIENT_SETTINGS.manualBearerToken,
  });
}

export async function saveClientSettings(
  partial: Partial<ClientSettings>
): Promise<ClientSettings> {
  const current = await loadClientSettings();
  const next = normalizeClientSettings({
    ...current,
    ...partial,
  });

  await Promise.all([
    SecureStore.setItemAsync(STORAGE_KEYS.serverUrl, next.serverUrl),
    SecureStore.setItemAsync(
      STORAGE_KEYS.similarityThreshold,
      String(next.similarityThreshold)
    ),
    SecureStore.setItemAsync(
      STORAGE_KEYS.ttsEnabled,
      next.ttsEnabled ? "true" : "false"
    ),
    SecureStore.setItemAsync(STORAGE_KEYS.ttsLanguage, next.ttsLanguage),
    SecureStore.setItemAsync(
      STORAGE_KEYS.continuousListeningEnabled,
      next.continuousListeningEnabled ? "true" : "false"
    ),
    SecureStore.setItemAsync(STORAGE_KEYS.wakeWord, next.wakeWord),
    SecureStore.setItemAsync(
      STORAGE_KEYS.bargeInEnabled,
      next.bargeInEnabled ? "true" : "false"
    ),
    SecureStore.setItemAsync(
      STORAGE_KEYS.manualBearerToken,
      next.manualBearerToken
    ),
  ]);

  return next;
}
