'use client';

import { useEffect, useRef, useState } from 'react';
import { useAppStore, type DanmakuSettings } from '@/lib/store';
import type { DanmakuSelection } from '@/lib/types';
import { DanmakuPicker } from './danmaku-picker';
import { Icon } from './icon';

const sliders = [
  ['fontSize', '字号', 12, 48, 1, 'px'], ['speed', '滚动用时', 1, 10, 1, '秒'],
  ['opacity', '不透明度', 10, 100, 10, '%'], ['marginTop', '顶部留白', 0, 100, 5, '%'],
  ['marginBottom', '底部留白', 0, 100, 5, '%'],
] as const;

interface Props {
  title: string; episode: number; manual?: DanmakuSelection;
  status: string; count?: number; loading: boolean; canReload: boolean;
  onReload: () => void; onClose: () => void; onMatch: (selection?: DanmakuSelection) => void;
}

export function DanmakuPanel({ title, episode, manual, status, count, loading, canReload, onReload, onClose, onMatch }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [picking, setPicking] = useState(false);
  const settings = useAppStore((s) => s.danmaku);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const update = (patch: Partial<DanmakuSettings>) => updateSettings({ danmaku: { ...settings, ...patch } });
  const showPicker = picking && settings.enabled;

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  // 视图切换会移除原按钮；焦点留在弹窗，方向键和空格才不会交给播放器。
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [showPicker]);

  return (
    <dialog ref={dialog} aria-labelledby="danmaku-heading" className={`danmaku-panel ${showPicker ? 'danmaku-picker' : ''}`}
      onCancel={(e) => { e.preventDefault(); if (showPicker) setPicking(false); else onClose(); }}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="flex max-h-[inherit] flex-col">
        <header className="flex shrink-0 items-center gap-2 border-b border-white/10 px-4 py-2.5">
          {showPicker ? (
            <button type="button" className="dm-tool" title="返回弹幕设置" aria-label="返回弹幕设置" onClick={() => setPicking(false)}>
              <Icon name="undo" className="size-4" />
            </button>
          ) : <Icon name="gear" className="size-4 text-emerald-300" />}
          <h2 ref={heading} tabIndex={-1} id="danmaku-heading" className="text-sm font-semibold">{showPicker ? '手动匹配弹幕' : '弹幕设置'}</h2>
          {!showPicker && count !== undefined && settings.enabled && <span className="rounded bg-emerald-400/10 px-1.5 py-0.5 text-xs tabular-nums text-emerald-300">{count} 条</span>}
          <button type="button" className="dm-tool ml-auto" aria-label="关闭弹幕面板" title="关闭" onClick={onClose}>
            <Icon name="close" className="size-4" />
          </button>
        </header>

        {showPicker ? <DanmakuPicker title={title} episode={episode} manual={manual}
          onApply={(value) => { onMatch(value); setPicking(false); }} /> : (
          <div className="space-y-3 overflow-y-auto overscroll-contain p-4">
            <label className="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium">
              启用弹幕<input className="dm-switch" type="checkbox" role="switch" checked={settings.enabled}
                onChange={(e) => update({ enabled: e.target.checked })} />
            </label>
            {settings.enabled && <>
              <section className="rounded-lg border border-emerald-300/20 bg-emerald-300/5 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-emerald-300">{manual ? '手动匹配' : '自动匹配'} · 第 {episode} 集</span>
                  <button type="button" className="dm-tool" title="重新加载本集弹幕" aria-label="重新加载本集弹幕"
                    disabled={loading || !canReload} onClick={onReload}><Icon name="refresh" className={`size-3.5 ${loading ? 'animate-spin' : ''}`} /></button>
                </div>
                <p role="status" className="break-words text-sm">{status}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-4">
                  <button type="button" className="dm-action" onClick={() => setPicking(true)}><Icon name="search" className="size-3.5" />手动匹配</button>
                  {manual && <button type="button" className="dm-action" onClick={() => onMatch()}><Icon name="undo" className="size-3.5" />恢复自动匹配</button>}
                </div>
              </section>
              <div className="flex justify-between gap-3 border-b border-white/10 pb-3 text-xs">
                {([['visible', '显示弹幕'], ['antiOverlap', '防止重叠']] as const).map(([key, label]) => (
                  <label key={key} className="flex cursor-pointer items-center gap-2">{label}
                    <input type="checkbox" role="switch" className="dm-switch" checked={settings[key]} onChange={(e) => update({ [key]: e.target.checked })} />
                  </label>
                ))}
              </div>
              <div className="space-y-2.5">
                {sliders.map(([key, label, min, max, step, unit]) => {
                  const value = key === 'opacity' ? Math.round(settings.opacity * 100) : settings[key];
                  return <label key={key} className="grid grid-cols-[4rem_1fr_3rem] items-center gap-2 text-xs text-neutral-300">
                    {label}<input type="range" aria-label={label} aria-valuetext={`${value}${unit}`} className="w-full accent-emerald-400" min={min} max={max} step={step}
                      value={value} onChange={(e) => update({ [key]: key === 'opacity' ? e.target.valueAsNumber / 100 : e.target.valueAsNumber })} />
                    <span className="text-right tabular-nums text-white">{value}{unit}</span>
                  </label>;
                })}
              </div>
              <fieldset className="border-t border-white/10 pt-2.5">
                <legend className="sr-only">弹幕类型</legend>
                <div className="flex gap-1" aria-label="弹幕类型">
                  {(['滚动', '顶部', '底部'] as const).map((label, index) => {
                    const mode = index as 0 | 1 | 2;
                    const active = settings.modes.includes(mode);
                    return <button key={mode} type="button" aria-pressed={active} disabled={active && settings.modes.length === 1}
                      className="dm-choice flex-1 text-center" title={active && settings.modes.length === 1 ? '至少保留一种弹幕类型' : label}
                      onClick={() => update({ modes: active ? settings.modes.filter((m) => m !== mode) : [...settings.modes, mode] })}>{label}</button>;
                  })}
                </div>
              </fieldset>
            </>}
          </div>
        )}
      </div>
    </dialog>
  );
}
