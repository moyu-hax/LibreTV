import { describe, expect, it } from 'vitest';
import { DEFAULT_PLAYBACK_BUFFER_MODE, getPlaybackBufferConfig } from './playback-buffer';

describe('播放缓冲模式', () => {
  it('默认强力模式采用 90 秒 / 180 MB 桌面缓冲', () => {
    expect(DEFAULT_PLAYBACK_BUFFER_MODE).toBe('max');
    expect(getPlaybackBufferConfig(DEFAULT_PLAYBACK_BUFFER_MODE)).toEqual({
      maxBufferLength: 90, backBufferLength: 60, maxBufferSize: 180_000_000, maxMaxBufferLength: 180,
    });
  });

  it('三种模式按强度递增，移动设备使用较小缓冲上限', () => {
    const standard = getPlaybackBufferConfig('standard');
    const enhanced = getPlaybackBufferConfig('enhanced');
    const max = getPlaybackBufferConfig('max');
    expect(standard.maxBufferLength).toBeLessThan(enhanced.maxBufferLength);
    expect(enhanced.maxBufferLength).toBeLessThan(max.maxBufferLength);
    expect(getPlaybackBufferConfig('max', true)).toEqual({
      maxBufferLength: 15, backBufferLength: 10, maxBufferSize: 40_000_000, maxMaxBufferLength: 60,
    });
  });
});
