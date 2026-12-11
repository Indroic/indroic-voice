import {
  AUDIO_SAMPLE_RATE,
  DEFAULT_SIMILARITY_THRESHOLD,
  type ClientSettings,
} from "@indroic-voice/shared";

export interface DesktopClientBootstrap {
  platform: "linux-desktop";
  targetDistro: "CachyOS";
  sampleRateHz: typeof AUDIO_SAMPLE_RATE;
  defaultThreshold: number;
}

export function createDesktopBootstrap(
  settings?: Partial<ClientSettings>
): DesktopClientBootstrap {
  return {
    platform: "linux-desktop",
    targetDistro: "CachyOS",
    sampleRateHz: AUDIO_SAMPLE_RATE,
    defaultThreshold: settings?.similarityThreshold ?? DEFAULT_SIMILARITY_THRESHOLD,
  };
}
