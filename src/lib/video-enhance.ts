/**
 * 本地画质增强（纯前端实时滤镜 + HLS 清晰度档位工具）：
 * - 基于原生 `<video>` 的 CSS filter + SVG 3×3 Unsharp Mask 卷积核实现，
 *   不劫持 `<video>` 渲染管线（零 Canvas 拷贝），兼容 NVIDIA RTX VSR / Edge 硬件超分，
 *   且完全在客户端运行，零服务端流量开销。
 * - 同时提供多码率 HLS Master Playlist 的清晰度格式化与最高档位选择。
 */

export type VideoEnhancePreset = 'original' | 'sharp' | 'cinema' | 'anime' | 'vivid' | 'custom';

export interface VideoEnhanceSettings {
  preset: VideoEnhancePreset;
  /** 锐化强度 0–100（0 表示关闭 SVG 卷积锐化，零额外开销） */
  sharpness: number;
  /** 对比度 70–140（默认 100） */
  contrast: number;
  /** 饱和度 60–150（默认 100） */
  saturate: number;
  /** 亮度 80–130（默认 100） */
  brightness: number;
}

export interface VideoEnhancePresetMeta {
  id: Exclude<VideoEnhancePreset, 'custom'>;
  label: string;
  desc: string;
  values: Omit<VideoEnhanceSettings, 'preset'>;
}

export const VIDEO_ENHANCE_PRESETS: readonly VideoEnhancePresetMeta[] = [
  {
    id: 'original',
    label: '原画',
    desc: '关闭后处理，原始画面直出',
    values: { sharpness: 0, contrast: 100, saturate: 100, brightness: 100 },
  },
  {
    id: 'sharp',
    label: '清晰锐化',
    desc: '轻度轮廓锐化，改善 720p/1080p 发糊',
    values: { sharpness: 45, contrast: 104, saturate: 102, brightness: 100 },
  },
  {
    id: 'cinema',
    label: '影院质感',
    desc: '沉稳暗部与通透对比，适合电影剧集',
    values: { sharpness: 25, contrast: 112, saturate: 108, brightness: 98 },
  },
  {
    id: 'anime',
    label: '动漫鲜艳',
    desc: '强化线条边缘与色彩饱和，适合番剧',
    values: { sharpness: 60, contrast: 106, saturate: 122, brightness: 101 },
  },
  {
    id: 'vivid',
    label: '通透明亮',
    desc: '提亮发灰片源，画面更清透',
    values: { sharpness: 35, contrast: 108, saturate: 114, brightness: 105 },
  },
] as const;

export const DEFAULT_VIDEO_ENHANCE: VideoEnhanceSettings = {
  preset: 'original',
  sharpness: 0,
  contrast: 100,
  saturate: 100,
  brightness: 100,
};

const clamp = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, n));
};

const VALID_PRESETS = new Set<VideoEnhancePreset>(['original', 'sharp', 'cinema', 'anime', 'vivid', 'custom']);

/** 清洗持久化/导入的画质增强配置，防止越界值导致画面全黑或过曝 */
export function normalizeVideoEnhance(raw: unknown): VideoEnhanceSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_VIDEO_ENHANCE };
  const obj = raw as Partial<VideoEnhanceSettings>;
  const preset: VideoEnhancePreset =
    typeof obj.preset === 'string' && VALID_PRESETS.has(obj.preset as VideoEnhancePreset)
      ? (obj.preset as VideoEnhancePreset)
      : 'original';
  return {
    preset,
    sharpness: clamp(obj.sharpness, 0, 100, 0),
    contrast: clamp(obj.contrast, 70, 140, 100),
    saturate: clamp(obj.saturate, 60, 150, 100),
    brightness: clamp(obj.brightness, 80, 130, 100),
  };
}

export function getPresetSettings(presetId: Exclude<VideoEnhancePreset, 'custom'>): VideoEnhanceSettings {
  const found = VIDEO_ENHANCE_PRESETS.find((p) => p.id === presetId) ?? VIDEO_ENHANCE_PRESETS[0];
  return { preset: found.id, ...found.values };
}

/** 是否启用了任何画质增强参数（全默认时返回 false，完全不挂 CSS filter） */
export function isEnhanceActive(s: VideoEnhanceSettings): boolean {
  return s.sharpness > 0 || s.contrast !== 100 || s.saturate !== 100 || s.brightness !== 100;
}

export function presetLabelOf(s: VideoEnhanceSettings): string {
  if (!isEnhanceActive(s)) return '原画';
  if (s.preset === 'custom') return '自定义';
  return VIDEO_ENHANCE_PRESETS.find((p) => p.id === s.preset)?.label ?? '已增强';
}

/**
 * 构建 3×3 拉普拉斯锐化卷积核（Unsharp Mask）：
 *   [  0, -k,    0 ]
 *   [ -k, 1+4k, -k ]
 *   [  0, -k,    0 ]
 * 矩阵元素之和恒为 1，不改变画面整体亮度；k 上限取 0.85，避免过度锐化产生白边振铃。
 */
export function buildSharpenMatrix(sharpness: number): string {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(sharpness) ? sharpness : 0));
  const k = Number(((clamped / 100) * 0.85).toFixed(4));
  const center = Number((1 + 4 * k).toFixed(4));
  const neg = k === 0 ? '0' : String(-k);
  return `0 ${neg} 0 ${neg} ${center} ${neg} 0 ${neg} 0`;
}

/** 组合作用在 `<video>` 上的 CSS filter 字符串；未增强时返回空串实现零开销直通 */
export function buildVideoFilterCss(s: VideoEnhanceSettings, svgFilterId: string): string {
  if (!isEnhanceActive(s)) return '';
  const parts: string[] = [];
  if (s.sharpness > 0) parts.push(`url(#${svgFilterId})`);
  if (s.brightness !== 100) parts.push(`brightness(${(s.brightness / 100).toFixed(2)})`);
  if (s.contrast !== 100) parts.push(`contrast(${(s.contrast / 100).toFixed(2)})`);
  if (s.saturate !== 100) parts.push(`saturate(${(s.saturate / 100).toFixed(2)})`);
  return parts.join(' ');
}

// —— 多码率 HLS 清晰度档位工具 ——

export interface RawHlsLevel {
  height?: number;
  width?: number;
  bitrate?: number;
}

export interface HlsQualityOption {
  /** hls.levels 中的原始下标 */
  index: number;
  height: number;
  bitrate: number;
  /** 面向用户的档位名，如 4K / 1080P / 720P */
  label: string;
}

function heightToLabel(height: number): string {
  if (height >= 2160) return '4K';
  if (height >= 1440) return '2K';
  if (height >= 1080) return '1080P';
  if (height >= 720) return '720P';
  if (height >= 480) return '480P';
  if (height > 0) return `${height}P`;
  return '未知';
}

/**
 * 把 hls.levels 整理为按清晰度降序排列的选项列表。
 * 若同分辨率存在多档码率（例如 1080P 低/高码率），自动追加 Mbps 区分。
 */
export function formatHlsLevels(levels: readonly RawHlsLevel[]): HlsQualityOption[] {
  if (!Array.isArray(levels) || levels.length === 0) return [];
  const items = levels.map((lvl, index) => ({
    index,
    height: typeof lvl.height === 'number' && lvl.height > 0 ? lvl.height : 0,
    bitrate: typeof lvl.bitrate === 'number' && lvl.bitrate > 0 ? lvl.bitrate : 0,
  }));

  const heightCounts = new Map<number, number>();
  for (const item of items) {
    heightCounts.set(item.height, (heightCounts.get(item.height) ?? 0) + 1);
  }

  return items
    .map((item) => {
      const base = item.height > 0 ? heightToLabel(item.height) : `档位 ${item.index + 1}`;
      const dup = (heightCounts.get(item.height) ?? 0) > 1;
      const suffix =
        dup && item.bitrate > 0
          ? ` · ${(item.bitrate / 1_000_000).toFixed(1)}M`
          : '';
      return {
        ...item,
        label: `${base}${suffix}`,
      };
    })
    .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate || a.index - b.index);
}

/** 返回最高画质档位下标（按分辨率优先、同分辨率取最高码率）；空列表返回 -1 */
export function pickHighestLevelIndex(levels: readonly RawHlsLevel[]): number {
  const sorted = formatHlsLevels(levels);
  return sorted.length > 0 ? sorted[0].index : -1;
}
