import type {
  AudioLevelEvent,
  EnrollSampleResult,
  SpeechErrorEvent,
  SpeechResultEvent,
  VoiceEngineStatus,
  VoiceProfileResult,
  WakeWordRejectedEvent,
  WakeWordVerifiedEvent,
} from "@indroic-voice/shared";

export type {
  AudioLevelEvent,
  EnrollSampleResult,
  SpeechErrorEvent,
  SpeechResultEvent,
  VoiceEngineStatus,
  VoiceProfileResult,
  WakeWordRejectedEvent,
  WakeWordVerifiedEvent,
};

export interface VoiceEngineEvents {
  onWakeWordVerified: (event: WakeWordVerifiedEvent) => void;
  onWakeWordRejected: (event: WakeWordRejectedEvent) => void;
  onAudioLevel: (event: AudioLevelEvent) => void;
  onSpeechResult: (event: SpeechResultEvent) => void;
  onSpeechError: (event: SpeechErrorEvent) => void;
}

export interface EventSubscription {
  remove(): void;
}
