export type PlaybackBufferMode = 'standard' | 'enhanced' | 'max';

export const DEFAULT_PLAYBACK_BUFFER_MODE: PlaybackBufferMode = 'max';

export interface PlaybackBufferConfig {
  maxBufferLength: number;
  backBufferLength: number;
  maxBufferSize: number;
  maxMaxBufferLength: number;
}

const DESKTOP_CONFIG: Record<PlaybackBufferMode, PlaybackBufferConfig> = {
  standard: { maxBufferLength: 30, backBufferLength: 30, maxBufferSize: 60_000_000, maxMaxBufferLength: 60 },
  enhanced: { maxBufferLength: 45, backBufferLength: 45, maxBufferSize: 90_000_000, maxMaxBufferLength: 90 },
  max: { maxBufferLength: 90, backBufferLength: 60, maxBufferSize: 180_000_000, maxMaxBufferLength: 180 },
};

const MOBILE_CONFIG: Record<PlaybackBufferMode, PlaybackBufferConfig> = {
  standard: { maxBufferLength: 8, backBufferLength: 5, maxBufferSize: 20_000_000, maxMaxBufferLength: 30 },
  enhanced: { maxBufferLength: 10, backBufferLength: 7, maxBufferSize: 30_000_000, maxMaxBufferLength: 45 },
  max: { maxBufferLength: 15, backBufferLength: 10, maxBufferSize: 40_000_000, maxMaxBufferLength: 60 },
};

export function getPlaybackBufferConfig(mode: PlaybackBufferMode, mobile = false): PlaybackBufferConfig {
  return { ...(mobile ? MOBILE_CONFIG : DESKTOP_CONFIG)[mode] };
}
