import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VIDEO_ENHANCE,
  buildSharpenMatrix,
  buildVideoFilterCss,
  formatHlsLevels,
  getPresetSettings,
  isEnhanceActive,
  normalizeVideoEnhance,
  pickHighestLevelIndex,
  presetLabelOf,
} from './video-enhance';

describe('video-enhance', () => {
  it('默认配置为原画且不生成 CSS filter（零开销直通）', () => {
    expect(isEnhanceActive(DEFAULT_VIDEO_ENHANCE)).toBe(false);
    expect(buildVideoFilterCss(DEFAULT_VIDEO_ENHANCE, 'f1')).toBe('');
    expect(presetLabelOf(DEFAULT_VIDEO_ENHANCE)).toBe('原画');
  });

  it('预设配置能正确生成 SVG 卷积 + CSS 调色滤镜', () => {
    const cinema = getPresetSettings('cinema');
    expect(isEnhanceActive(cinema)).toBe(true);
    expect(presetLabelOf(cinema)).toBe('影院质感');
    const css = buildVideoFilterCss(cinema, 'libretv-sharpen');
    expect(css).toContain('url(#libretv-sharpen)');
    expect(css).toContain('contrast(1.12)');
    expect(css).toContain('saturate(1.08)');
    expect(css).toContain('brightness(0.98)');
  });

  it('仅调整调色参数而锐化为 0 时，不挂载 SVG 滤镜', () => {
    const css = buildVideoFilterCss(
      { preset: 'custom', sharpness: 0, contrast: 115, saturate: 100, brightness: 100 },
      's1'
    );
    expect(css).toBe('contrast(1.15)');
  });

  it('锐化卷积核元素之和恒等于 1（不改变整体亮度）', () => {
    for (const strength of [0, 25, 50, 100]) {
      const nums = buildSharpenMatrix(strength).split(' ').map(Number);
      expect(nums).toHaveLength(9);
      const sum = nums.reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 3);
    }
  });

  it('normalizeVideoEnhance 清洗非法或越界值', () => {
    expect(normalizeVideoEnhance(null)).toEqual(DEFAULT_VIDEO_ENHANCE);
    expect(
      normalizeVideoEnhance({
        preset: 'invalid' as never,
        sharpness: 999,
        contrast: 10,
        saturate: 500,
        brightness: Number.NaN,
      })
    ).toEqual({
      preset: 'original',
      sharpness: 100,
      contrast: 70,
      saturate: 150,
      brightness: 100,
    });
  });

  it('formatHlsLevels 按分辨率和码率降序排列，同分辨率附加 Mbps 区分', () => {
    const levels = [
      { height: 720, bitrate: 1_500_000 },
      { height: 1080, bitrate: 2_800_000 },
      { height: 1080, bitrate: 5_200_000 },
      { height: 2160, bitrate: 12_000_000 },
    ];
    const formatted = formatHlsLevels(levels);
    expect(formatted.map((l) => l.label)).toEqual(['4K', '1080P · 5.2M', '1080P · 2.8M', '720P']);
    expect(formatted.map((l) => l.index)).toEqual([3, 2, 1, 0]);
    expect(pickHighestLevelIndex(levels)).toBe(3);
  });

  it('pickHighestLevelIndex 空列表返回 -1', () => {
    expect(pickHighestLevelIndex([])).toBe(-1);
  });
});
