import type {
  AudioLevelEvent,
  EnrollSampleResult,
  VoiceEngineStatus,
  VoiceProfileResult,
  WakeWordRejectedEvent,
  WakeWordVerifiedEvent,
} from "@indroic-voice/shared";

export type {
  AudioLevelEvent,
  EnrollSampleResult,
  VoiceEngineStatus,
  VoiceProfileResult,
  WakeWordRejectedEvent,
  WakeWordVerifiedEvent,
};

export interface VoiceEngineEvents {
  onWakeWordVerified: (event: WakeWordVerifiedEvent) => void;
  onWakeWordRejected: (event: WakeWordRejectedEvent) => void;
  onAudioLevel: (event: AudioLevelEvent) => void;
}

export interface EventSubscription {
  remove(): void;
}
