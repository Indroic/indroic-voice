import { requireOptionalNativeModule } from "expo-modules-core";
import {
  DEFAULT_SIMILARITY_THRESHOLD,
  type AudioLevelEvent,
  type EnrollSampleResult,
  type VoiceEngineStatus,
  type VoiceProfileResult,
  type WakeWordRejectedEvent,
  type WakeWordVerifiedEvent,
} from "@indroic-voice/shared";
import type { EventSubscription } from "./VoiceEngine.types";

interface NativeVoiceEngineModule {
  startService(): Promise<void>;
  stopService(): Promise<void>;
  enrollVoiceSample(audioPath: string): Promise<EnrollSampleResult>;
  resetEnrollment(): Promise<void>;
  saveVoiceProfile(): Promise<VoiceProfileResult>;
  setSimilarityThreshold(value: number): Promise<void>;
  getStatus(): Promise<VoiceEngineStatus>;
  addListener?(
    eventName: "onWakeWordVerified" | "onWakeWordRejected" | "onAudioLevel",
    listener: (payload: unknown) => void
  ): EventSubscription;
}

const nativeModule =
  requireOptionalNativeModule<NativeVoiceEngineModule>("VoiceEngine");

const FALLBACK_STATUS: VoiceEngineStatus = {
  running: false,
  hasOwnerProfile: false,
  similarityThreshold: DEFAULT_SIMILARITY_THRESHOLD,
  pendingSamples: 0,
  sherpaReady: false,
  abi: "unavailable",
};

export function isVoiceEngineAvailable(): boolean {
  return nativeModule !== null;
}

export async function startService(): Promise<void> {
  if (!nativeModule) {
    throw new Error(
      "VoiceEngine nativo no disponible. Compila el proyecto con Expo Prebuild para Android (arm64-v8a)."
    );
  }
  await nativeModule.startService();
}

export async function stopService(): Promise<void> {
  if (!nativeModule) return;
  await nativeModule.stopService();
}

export async function enrollVoiceSample(
  audioPath: string
): Promise<EnrollSampleResult> {
  if (!nativeModule) {
    throw new Error("VoiceEngine nativo no disponible para enrolamiento.");
  }
  return nativeModule.enrollVoiceSample(audioPath);
}

export async function resetEnrollment(): Promise<void> {
  if (!nativeModule) return;
  await nativeModule.resetEnrollment();
}

export async function saveVoiceProfile(): Promise<VoiceProfileResult> {
  if (!nativeModule) {
    throw new Error("VoiceEngine nativo no disponible para guardar perfil vocal.");
  }
  return nativeModule.saveVoiceProfile();
}

export async function setSimilarityThreshold(value: number): Promise<void> {
  if (!nativeModule) return;
  await nativeModule.setSimilarityThreshold(value);
}

export async function getStatus(): Promise<VoiceEngineStatus> {
  if (!nativeModule) {
    return FALLBACK_STATUS;
  }
  return nativeModule.getStatus();
}

export function addWakeWordVerifiedListener(
  listener: (event: WakeWordVerifiedEvent) => void
): EventSubscription {
  if (!nativeModule?.addListener) {
    return { remove: () => undefined };
  }
  return nativeModule.addListener("onWakeWordVerified", (payload) => {
    listener(payload as WakeWordVerifiedEvent);
  });
}

export function addWakeWordRejectedListener(
  listener: (event: WakeWordRejectedEvent) => void
): EventSubscription {
  if (!nativeModule?.addListener) {
    return { remove: () => undefined };
  }
  return nativeModule.addListener("onWakeWordRejected", (payload) => {
    listener(payload as WakeWordRejectedEvent);
  });
}

export function addAudioLevelListener(
  listener: (event: AudioLevelEvent) => void
): EventSubscription {
  if (!nativeModule?.addListener) {
    return { remove: () => undefined };
  }
  return nativeModule.addListener("onAudioLevel", (payload) => {
    listener(payload as AudioLevelEvent);
  });
}
