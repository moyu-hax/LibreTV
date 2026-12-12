'use client';

import { useEffect, useRef } from 'react';
import { useAppStore } from '@/lib/store';
import {
  DEFAULT_VIDEO_ENHANCE,
  VIDEO_ENHANCE_PRESETS,
  getPresetSettings,
  isEnhanceActive,
  type HlsQualityOption,
  type VideoEnhanceSettings,
} from '@/lib/video-enhance';
import { qualityLabel } from '@/lib/quality';
import { Icon } from './icon';
import { cn } from '@/lib/utils';

const SLIDERS = [
  ['sharpness', '锐化强度', 0, 100, 5, '%'],
  ['contrast', '对比度', 70, 140, 1, '%'],
  ['saturate', '饱和度', 60, 150, 1, '%'],
  ['brightness', '亮度', 80, 130, 1, '%'],
] as const;

interface VideoEnhancePanelProps {
  /** 多码率 HLS 清晰度列表（单码率源时为空数组） */
  hlsLevels: HlsQualityOption[];
  /** 当前选中的 HLS 档位下标；-1 表示自动 */
  selectedLevel: number;
  /** 实际正在播放的视频高度（像素），用于展示当前分辨率 */
  activeHeight?: number;
  onSelectLevel: (levelIndex: number) => void;
  onClose: () => void;
}

/**
 * 播放器「画质增强」浮层（native <dialog>，全屏子树内同样可见，移动端退化为底部面板）：
 * - 多码率清晰度切换 + 优先最高画质开关；
 * - 一键预设（原画 / 清晰锐化 / 影院质感 / 动漫鲜艳 / 通透明亮）+ 精细滑块；
 * - 全程作用在原生 <video> 上，零 Canvas 拷贝、零服务端流量，兼容显卡硬件超分。
 */
export function VideoEnhancePanel({
  hlsLevels,
  selectedLevel,
  activeHeight,
  onSelectLevel,
  onClose,
}: VideoEnhancePanelProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const settings = useAppStore((s) => s.videoEnhance);
  const preferHighestQuality = useAppStore((s) => s.preferHighestQuality);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const active = isEnhanceActive(settings);
  const activePresetMeta = VIDEO_ENHANCE_PRESETS.find((p) => p.id === settings.preset);
  const resBadge = qualityLabel(activeHeight);

  const patchEnhance = (patch: Partial<VideoEnhanceSettings>) => {
    updateSettings({ videoEnhance: { ...settings, ...patch } });
  };

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    heading.current?.focus({ preventScroll: true });
    return () => {
      if (el.open) el.close();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="video-enhance-heading"
      className="danmaku-panel !w-[22rem] !border-white/15 !bg-[#111723]/95 backdrop-blur-xl"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[inherit] flex-col">
        <header className="flex shrink-0 items-center gap-2 border-b border-white/10 px-4 py-3">
          <Icon name="sparkles" className="size-4 text-sky-400" />
          <h2 ref={heading} tabIndex={-1} id="video-enhance-heading" className="text-sm font-semibold text-white outline-none">
            画质与增强
          </h2>
          {resBadge && (
            <span className="rounded-full bg-sky-400/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-sky-300">
              {resBadge}
            </span>
          )}
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              className="dm-tool"
              title="恢复原画"
              aria-label="恢复原画"
              disabled={!active}
              onClick={() => updateSettings({ videoEnhance: { ...DEFAULT_VIDEO_ENHANCE } })}
            >
              <Icon name="undo" className="size-3.5" />
            </button>
            <button
              type="button"
              className="dm-tool"
              aria-label="关闭画质增强面板"
              title="关闭"
              onClick={onClose}
            >
              <Icon name="close" className="size-4" />
            </button>
          </div>
        </header>

        <div className="space-y-4 overflow-y-auto overscroll-contain p-4 scrollbar-thin">
          {/* 清晰度与码率策略 */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-neutral-300">多码率策略</span>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-neutral-300">
                优先最高画质
                <input
                  type="checkbox"
                  role="switch"
                  className="dm-switch checked:!bg-sky-500"
                  checked={preferHighestQuality}
                  onChange={(e) => updateSettings({ preferHighestQuality: e.target.checked })}
                />
              </label>
            </div>

            {hlsLevels.length > 1 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="清晰度档位">
                <button
                  type="button"
                  aria-pressed={selectedLevel === -1}
                  className={cn(
                    'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                    selectedLevel === -1
                      ? 'border-sky-400/50 bg-sky-400/15 text-sky-200'
                      : 'border-white/10 bg-white/5 text-neutral-300 hover:bg-white/10'
                  )}
                  onClick={() => onSelectLevel(-1)}
                >
                  自动
                </button>
                {hlsLevels.map((lvl) => {
                  const isSelected = selectedLevel === lvl.index;
                  return (
                    <button
                      key={lvl.index}
                      type="button"
                      aria-pressed={isSelected}
                      className={cn(
                        'rounded-lg border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors',
                        isSelected
                          ? 'border-sky-400/50 bg-sky-400/15 text-sky-200'
                          : 'border-white/10 bg-white/5 text-neutral-300 hover:bg-white/10'
                      )}
                      onClick={() => onSelectLevel(lvl.index)}
                    >
                      {lvl.label}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* 画面预设 */}
          <section className="space-y-2 border-t border-white/10 pt-3.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-neutral-300">画面预设</span>
              <span className="text-[11px] text-neutral-400 truncate">
                {settings.preset === 'custom' ? '自定义参数' : activePresetMeta?.desc}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="画面风格预设">
              {VIDEO_ENHANCE_PRESETS.map((preset) => {
                const isSelected = settings.preset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isSelected}
                    className={cn(
                      'rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors',
                      isSelected
                        ? 'border-sky-400/50 bg-sky-400/15 text-sky-200'
                        : 'border-white/10 bg-white/5 text-neutral-300 hover:bg-white/10'
                    )}
                    onClick={() => updateSettings({ videoEnhance: getPresetSettings(preset.id) })}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 精细调校滑块 */}
          <section className="space-y-2.5 border-t border-white/10 pt-3.5">
            {SLIDERS.map(([key, label, min, max, step, unit]) => {
              const value = settings[key];
              return (
                <label
                  key={key}
                  className="grid grid-cols-[4rem_1fr_3rem] items-center gap-2 text-xs text-neutral-300"
                >
                  <span>{label}</span>
                  <input
                    type="range"
                    aria-label={label}
                    aria-valuetext={`${value}${unit}`}
                    className="w-full accent-sky-400 cursor-pointer"
                    min={min}
                    max={max}
                    step={step}
                    value={value}
                    onChange={(e) =>
                      patchEnhance({
                        preset: 'custom',
                        [key]: e.target.valueAsNumber,
                      })
                    }
                  />
                  <span className="text-right tabular-nums text-white">
                    {value}
                    {unit}
                  </span>
                </label>
              );
            })}
          </section>

          <p className="rounded-lg bg-white/5 px-3 py-2 text-[11px] leading-relaxed text-neutral-400">
            实时滤镜直接在浏览器本地渲染，不消耗服务器流量，且兼容 NVIDIA RTX VSR / Edge 硬件超分辨率。
          </p>
        </div>
      </div>
    </dialog>
  );
}
