import * as Speech from "expo-speech";

export function speakResponse(
  text: string,
  options?: {
    language?: string;
    onDone?: () => void;
    onError?: () => void;
  }
): void {
  const clean = text.trim();
  if (!clean) return;

  Speech.stop();
  Speech.speak(clean, {
    language: options?.language ?? "es-ES",
    pitch: 1.0,
    rate: 1.02,
    onDone: options?.onDone,
    onStopped: options?.onDone,
    onError: options?.onError,
  });
}

export function stopSpeaking(): void {
  Speech.stop();
}
