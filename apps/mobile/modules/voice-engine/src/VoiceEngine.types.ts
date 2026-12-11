import type {
  AudioLevelEvent,
  EnrollSampleResult,
  VoiceEngineStatus,
  VoiceProfileResult,
  WakeWordVerifiedEvent,
} from "@indroic-voice/shared";

export type {
  AudioLevelEvent,
  EnrollSampleResult,
  VoiceEngineStatus,
  VoiceProfileResult,
  WakeWordVerifiedEvent,
};

export interface VoiceEngineEvents {
  onWakeWordVerified: (event: WakeWordVerifiedEvent) => void;
  onAudioLevel: (event: AudioLevelEvent) => void;
}

export interface EventSubscription {
  remove(): void;
}
