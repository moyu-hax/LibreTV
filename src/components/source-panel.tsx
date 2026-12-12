'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { isQualityEntryFresh, qualityKey, qualityLabel } from '@/lib/quality';
import { resolveSource, useAppStore } from '@/lib/store';
import type { SearchResultItem, SourceConfig } from '@/lib/types';
import { buildWatchUrl, cn } from '@/lib/utils';
import { Icon } from './icon';

interface Candidate {
  source: SourceConfig;
  result: SearchResultItem;
}

/** 播放页常驻栏目：逐源搜索，串行静音验证当前集，成功一条就显示一条。 */
export function SourcePanel({
  currentTitle, currentSource, currentVodId, currentIndex,
}: {
  currentTitle: string;
  currentSource: SourceConfig;
  currentVodId: string;
  currentIndex: number;
}) {
  const store = useAppStore();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [searching, setSearching] = useState(true);
  const [testingKey, setTestingKey] = useState('');
  const [searchError, setSearchError] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  // 换源后保留其他来源的验证，只更新当前项，避免重新搜索和下载。
  const currentRef = useRef({ sourceKey: currentSource.key, vodId: currentVodId });
  currentRef.current = { sourceKey: currentSource.key, vodId: currentVodId };

  const sources = useMemo(() => {
    const seen = new Set<string>();
    return store.selectedKeys
      .map((key) => resolveSource(store, key))
      .filter((source): source is SourceConfig => {
        if (!source || seen.has(source.key)) return false;
        seen.add(source.key);
        return true;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.selectedKeys, store.customAPIs, store.envSources]);

  const { yellowFilter, adFilter, preferHighestQuality } = store;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const pending: Candidate[] = [];
    const seen = new Set<string>();
    let running = false;
    setCandidates([]);
    setSearching(true);
    setTestingKey('');
    setSearchError('');

    const run = async () => {
      if (running) return;
      running = true;
      while (pending.length > 0 && !signal.aborted) {
        const { source, result } = pending.shift()!;
        // 当前源由正式播放器验证，后台不重复下载同一份视频。
        const current = currentRef.current;
        if (source.key === current.sourceKey && result.vodId === current.vodId) continue;
        const key = qualityKey(source.key, result.vodId, currentIndex);
        const cached = useAppStore.getState().qualityMap[key];
        if (!retryCount && cached?.playable !== undefined && isQualityEntryFresh(cached)) continue;
        setTestingKey(key);
        try {
          // 与正式播放复用详情，切换时无需再次等待上游接口。
          const detail = await queryClient.fetchQuery({
            queryKey: ['detail', source.key, result.vodId, source.url],
            queryFn: () => api.detail(result.vodId, source, signal),
            staleTime: 5 * 60_000,
            retry: false,
          });
          if (signal.aborted) return;
          const url = detail.episodes[currentIndex];
          const { probePlayback } = await import('@/lib/playback-probe');
          const playback = url
            ? await probePlayback(
                url, signal, adFilter, `${new URL(source.url).origin}/`, preferHighestQuality,
                useAppStore.getState().videoCorsApiUrl, useAppStore.getState().videoCorsApiKey
              )
            : { playable: false, error: '此来源没有当前集' };
          if (signal.aborted) return;
          useAppStore.getState().setQuality({
            [key]: { ...playback, from: 'probe', timestamp: Date.now() },
          });
        } catch (error) {
          if (signal.aborted) return;
          useAppStore.getState().setQuality({
            [key]: { from: 'probe', playable: false, error: error instanceof Error ? error.message : '试播失败', timestamp: Date.now() },
          });
        }
      }
      running = false;
      if (!signal.aborted) setTestingKey('');
    };

    const accept = (source: SourceConfig, list: SearchResultItem[]) => {
      if (signal.aborted || seen.has(source.key)) return;
      seen.add(source.key);
      const title = currentTitle.trim();
      const result = list.find((item) => item.name.trim() === title)
        ?? list.find((item) => item.name.trim().startsWith(title));
      if (!result) return;
      const candidate = { source, result };
      setCandidates((prev) => [...prev, candidate]);
      pending.push(candidate);
      void run();
    };

    void api.search(currentTitle, sources, yellowFilter, {
      signal,
      onSource: (outcome) => {
        const source = sources.find((item) => item.key === outcome.sourceKey);
        if (source && outcome.ok) accept(source, outcome.list);
      },
    }).then(({ list }) => {
      for (const source of sources) accept(source, list.filter((item) => item.sourceKey === source.key));
    }).catch((error: unknown) => {
      if (!signal.aborted) setSearchError(error instanceof Error ? error.message : '来源搜索失败');
    }).finally(() => {
      if (!signal.aborted) setSearching(false);
    });

    return () => controller.abort();
  }, [currentTitle, currentIndex, sources, yellowFilter, adFilter, preferHighestQuality, retryCount, queryClient]);

  const currentKey = qualityKey(currentSource.key, currentVodId, currentIndex);
  const currentQuality = store.qualityMap[currentKey];
  const alternatives = candidates.filter(({ source, result }) => {
    if (source.key === currentSource.key && result.vodId === currentVodId) return false;
    const entry = store.qualityMap[qualityKey(source.key, result.vodId, currentIndex)];
    return entry?.playable === true && isQualityEntryFresh(entry);
  });
  const busy = searching || !!testingKey;

  return (
    <section className="bg-surface-raised/90 border border-line/80 rounded-2xl p-4 shadow-soft-card dark:shadow-cinema-card" aria-labelledby="playback-sources-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="playback-sources-title" className="text-sm font-semibold text-content">播放源</h2>
        <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => setRetryCount((count) => count + 1)} aria-label="重新检测播放源">
          <Icon name="refresh" className={cn('size-3.5', busy && 'animate-spin')} />
          {busy ? '检测中' : '重新检测'}
        </button>
      </div>
      <p className="mt-1 text-[11px] text-faint" role="status">
        {busy ? `后台验证第 ${currentIndex + 1} 集 · ${alternatives.length} 个来源可切换` : `${alternatives.length} 个来源可切换 · 第 ${currentIndex + 1} 集`}
      </p>
      <div className="mt-3 space-y-2 max-h-72 overflow-y-auto scrollbar-thin">
        <div className="rounded-xl border border-accent/40 bg-accent/5 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-content truncate">{currentSource.name}</span>
            <span className="shrink-0 text-accent">当前来源</span>
          </div>
          <p className="mt-1 text-[11px] text-faint">
            {currentQuality?.playable === false ? '播放失败，请切换其他来源' : currentQuality?.playable ? `${qualityLabel(currentQuality.height) ?? '已验证'} · 已验证可播` : '正在加载视频…'}
          </p>
        </div>
        {alternatives.map(({ source, result }) => {
          const entry = store.qualityMap[qualityKey(source.key, result.vodId, currentIndex)];
          return (
            <button key={`${source.key}:${result.vodId}`} type="button" className="w-full rounded-xl border border-line/80 bg-chip/60 px-3 py-2.5 text-left hover:border-accent/50 hover:bg-accent/5 transition-colors"
              aria-label={`切换到 ${source.name}`}
              onClick={() => router.push(buildWatchUrl({ sourceKey: source.key, vodId: result.vodId, index: currentIndex, title: currentTitle, sourceUrl: source.url, detail: source.detail }))}>
              <span className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-content truncate">{source.name}</span>
                <span className="shrink-0 text-accent tabular-nums">{qualityLabel(entry.height) ?? '已验证'}</span>
              </span>
              <span className="mt-1 flex items-center justify-between text-[11px] text-faint">
                <span>{entry.route === 'corsapi' ? 'CORSAPI 线路' : entry.route === 'proxy' ? '本站代理线路' : '直连线路'}</span>
                <span className="text-success">可播放</span>
              </span>
            </button>
          );
        })}
      </div>
      {!busy && alternatives.length === 0 && <p className="mt-3 text-xs text-faint">当前集暂未找到其他可播放来源</p>}
      {searchError && <p className="mt-2 text-xs text-warning">{searchError}</p>}
    </section>
  );
}
