'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import type { DanmakuSelection } from '@/lib/types';
import { useDanmakuProfile } from '@/lib/danmaku-profile';
import { Icon } from './icon';

export function DanmakuPicker({ title, episode, manual, onApply }: {
  title: string; episode: number; manual?: DanmakuSelection; onApply: (selection: DanmakuSelection) => void;
}) {
  const [input, setInput] = useState(title);
  const [keyword, setKeyword] = useState(title.trim());
  const [selectedId, setSelectedId] = useState(manual?.workId);
  const [descending, setDescending] = useState(false);
  const { config, revision } = useDanmakuProfile();
  const works = useQuery({
    queryKey: ['danmaku-works', revision, keyword], queryFn: ({ signal }) => api.danmakuWorks(keyword, config, signal),
    enabled: Boolean(keyword), staleTime: 5 * 60_000, retry: false,
  });
  const results = works.data?.works ?? [];
  const work = results.find((w) => w.id === selectedId) ?? results[0];
  const episodes = useQuery({
    queryKey: ['danmaku-episodes', revision, work?.id], queryFn: ({ signal }) => api.danmakuEpisodes(work!.id, config, signal),
    enabled: Boolean(work), staleTime: 5 * 60_000, retry: false,
  });
  const list = episodes.data?.episodes ?? [];

  return (
    <div className="min-h-0 overflow-y-auto overscroll-contain p-4">
      <form className="flex gap-2" onSubmit={(e) => {
        e.preventDefault();
        const next = input.trim();
        if (next === keyword) { void works.refetch(); return; }
        setKeyword(next); setSelectedId(undefined);
      }}>
        <input type="search" aria-label="搜索弹幕作品" placeholder="输入片名" value={input} onChange={(e) => setInput(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-white/20 bg-white/5 px-2.5 py-1.5 text-sm" />
        <button type="submit" className="dm-choice inline-flex items-center gap-1.5" disabled={!input.trim() || works.isFetching}>
          <Icon name="search" className="size-4" />搜索</button>
      </form>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <section className="min-w-0">
          <h3 className="mb-2 text-xs text-neutral-400">作品{results.length > 0 && ` · ${results.length}`}</h3>
          <div className="max-h-32 space-y-1 overflow-y-auto overscroll-contain sm:max-h-[48dvh]">
            {works.isFetching ? <p role="status">正在搜索作品…</p> : works.isError ? <p role="alert">{works.error.message}</p>
              : !results.length ? <p role="status">{keyword ? '没有找到作品，请更换片名' : '请输入片名'}</p>
              : results.map((w) => (
                <button type="button" key={w.id} aria-pressed={w.id === work?.id} className="dm-choice block w-full text-left" onClick={() => setSelectedId(w.id)}>
                  <span className="block break-words">{w.title}</span>
                  {(w.year || w.count != null) && <span className="text-xs opacity-75">{[w.year, w.count != null ? `${w.count} 集` : ''].filter(Boolean).join(' · ')}</span>}
                </button>
              ))}
          </div>
        </section>
        <section className="min-w-0">
          <div className="mb-2 flex items-center justify-between text-xs text-neutral-400">
            <h3>选择弹幕剧集</h3>
            {list.length > 1 && <button type="button" className="inline-flex items-center gap-1 hover:text-white" onClick={() => setDescending(!descending)}>
              <Icon name="arrowDown" className={`size-3 ${descending ? 'rotate-180' : ''}`} />{descending ? '倒序' : '正序'}</button>}
          </div>
          <div className="max-h-[30dvh] space-y-1 overflow-y-auto overscroll-contain sm:max-h-[48dvh]">
            {!work ? <p>尚未选择作品</p> : episodes.isFetching ? <p role="status">正在读取剧集…</p>
              : episodes.isError ? <p role="alert">{episodes.error.message} <button type="button" className="dm-action" onClick={() => void episodes.refetch()}>重试</button></p>
              : !list.length ? <p role="status">此作品没有可选剧集</p>
              : (descending ? [...list].reverse() : list).map((ep, i) => {
                const number = ep.number ?? (descending ? list.length - i : i + 1);
                return <button type="button" key={ep.id} className="dm-choice flex w-full items-center justify-between gap-2 text-left"
                  onClick={() => onApply({ workId: work.id, title: work.title, episodeId: ep.id, episode: ep.title })}>
                  <span className="min-w-0 break-words">{ep.title}</span>
                  {manual?.episodeId === ep.id ? <span className="shrink-0 text-emerald-300">已选</span>
                    : number === episode && <span className="shrink-0 text-emerald-300">当前集号</span>}
                </button>;
              })}
          </div>
        </section>
      </div>
    </div>
  );
}
