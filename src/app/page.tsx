'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Header, requestOpenSettings } from '@/components/header';
import { RecommendSection } from '@/components/douban-section';
import { DetailModal } from '@/components/detail-modal';
import { AggregatedCard, aggregateResults } from '@/components/video-card';
import { useAppStore, resolveSource, isInDisabledSubscription } from '@/lib/store';
import { api } from '@/lib/client-api';
import type { SearchResultItem, SourceSearchOutcome } from '@/lib/types';
import { SearchHistoryDropdown, useSearchHistory } from '@/components/search-history';
import { cn, validateSourceUrl } from '@/lib/utils';
import { useToast } from '@/components/toast';
import { EmptyState, Spinner } from '@/components/states';
import { Icon } from '@/components/icon';

/**
 * 首页：搜索（URL ?s= 驱动，可后退/分享）+ 豆瓣推荐。
 * 搜索状态由 React Query 管理，失败源在结果区顶部以非阻塞方式展示。
 */
/** 搜索结果分批渲染的批大小：一次挂载上千张卡片会明显掉帧 */
const RESULT_PAGE_SIZE = 60;

export default function HomePage() {
  return (
    <Suspense>
      <HomeContent />
    </Suspense>
  );
}

function HomeContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const urlQuery = searchParams.get('s') || '';
  // 精确订阅所需字段（对齐 live 页的做法）：搜索流式期间逐源写健康度、
  // 打开设置抽屉/历史面板等无关 store 变化，都不应触发首页整树重渲染
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const selectedKeys = useAppStore((s) => s.selectedKeys);
  const yellowFilter = useAppStore((s) => s.yellowFilter);
  const subscriptions = useAppStore((s) => s.subscriptions);
  const [input, setInput] = useState(urlQuery);
  const [detailItem, setDetailItem] = useState<SearchResultItem | null>(null);
  /** 流式搜索中已结算的源（data 就绪前用于增量渲染） */
  const [streamedOutcomes, setStreamedOutcomes] = useState<SourceSearchOutcome[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  // URL 驱动搜索：?s= 变化时回填输入框
  useEffect(() => {
    if (urlQuery) setInput(urlQuery);
  }, [urlQuery]);

  // 快捷键 `/` 快速聚焦搜索框（不在输入框/弹窗内时生效）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 源名回显：失败提示里显示友好名称而非裸 key
  const sourceName = (key: string) =>
    customAPIs.find((a) => a.key === key)?.name ??
    envSources.find((a) => a.key === key)?.name ??
    key;

  const selectedSources = useMemo(() => {
    // selectedKeys 可能含历史残留的重复 key：按 key 去重，避免同源重复搜索
    const seen = new Set<string>();
    return selectedKeys
      .map((key) => resolveSource({ customAPIs, envSources }, key))
      .filter((s): s is NonNullable<typeof s> => {
        if (!s || !validateSourceUrl(s.url) || seen.has(s.key)) return false;
        seen.add(s.key);
        return true;
      })
      // 所属订阅被整体停用的源同样跳过（无损：各源勾选状态保留，重新启用即恢复）
      .filter((s) => !isInDisabledSubscription({ subscriptions }, s.key));
  }, [customAPIs, envSources, selectedKeys, subscriptions]);
  // 来自已关闭订阅的源：勾选状态还在，但本次搜索用不到，必须明确告知
  const offSubscriptionSources = useMemo(
    () =>
      selectedKeys.filter(
        (key) => isInDisabledSubscription({ subscriptions }, key)
      ),
    [selectedKeys, subscriptions]
  );

  const searchQuery = useQuery({
    queryKey: ['search', urlQuery, selectedKeys, yellowFilter],
    // 与 runSearch 的截断规则保持一致：顶栏搜索 / 手动构造长链接不会绕过上限
    queryFn: ({ signal }) => {
      setStreamedOutcomes([]);
      return api.search(urlQuery.slice(0, 100), selectedSources, yellowFilter, {
        signal,
        // 逐源结算即更新：结果边搜边渲染，同时滚动健康度
        onSource: (outcome) => {
          setStreamedOutcomes((prev) => [...prev, outcome]);
          useAppStore.getState().recordSourceHealth([outcome]);
        },
      });
    },
    enabled: Boolean(urlQuery) && selectedSources.length > 0,
    // 5 分钟内从播放页返回时直接使用缓存，不重新搜索（服务端另有 60s 结果缓存兜底）
    staleTime: 300_000,
  });

  // 最近搜索改为搜索框下拉（聚焦展开、按输入过滤），不再常驻首屏
  const searchHistory = useSearchHistory(input);

  const runSearch = (q: string) => {
    const query = q.trim().slice(0, 100);
    if (!query) {
      toast('请输入搜索内容', 'info');
      inputRef.current?.focus();
      return;
    }
    if (selectedSources.length === 0) {
      toast('请先在设置中添加并勾选点播源', 'warning');
      return;
    }
    router.push(`/?s=${encodeURIComponent(query)}`, { scroll: false });
    searchHistory.record(query);
  };

  const pickHistory = (text: string) => {
    setInput(text);
    searchHistory.close();
    runSearch(text);
  };

  const isSearching = Boolean(urlQuery) && searchQuery.isFetching && !searchQuery.data;
  // 聚合数据未就绪时，用已结算源的结果增量渲染（健康源不再等坏源超时）
  const streamedList = useMemo(
    () => streamedOutcomes.flatMap((o) => o.list),
    [streamedOutcomes]
  );
  const list = useMemo(
    () => searchQuery.data?.list ?? (isSearching ? streamedList : []),
    [searchQuery.data, isSearching, streamedList]
  );
  const failures =
    searchQuery.data?.failures ??
    streamedOutcomes
      .filter((o) => !o.ok)
      .map((o) => ({ sourceKey: o.sourceKey, error: o.error || '请求失败', timedOut: o.timedOut }));
  // 跨源同名聚合：同名影片合并为一张卡片，展开后可选择具体来源
  const groups = useMemo(() => aggregateResults(list), [list]);

  // 分批渲染：新一次搜索（groups 变化）时重置回首批
  const [visibleCount, setVisibleCount] = useState(RESULT_PAGE_SIZE);
  const visibleGroups = useMemo(() => groups.slice(0, visibleCount), [groups, visibleCount]);
  useEffect(() => setVisibleCount(RESULT_PAGE_SIZE), [groups]);

  return (
    <div className="flex flex-1 flex-col">
      <Header />

      <main className="relative flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* 首屏影院光晕 */}
        {!urlQuery && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 -top-6 h-[380px] -z-10 overflow-hidden"
          >
            <div
              className="mx-auto h-full max-w-3xl opacity-90 dark:opacity-100"
              style={{
                background:
                  'radial-gradient(58% 58% at 50% 10%, rgb(var(--c-accent) / 0.14) 0%, rgba(99, 102, 241, 0.05) 45%, transparent 75%)',
              }}
            />
          </div>
        )}

        {/* 搜索英雄区 */}
        <section className={cn('flex flex-col items-center', urlQuery ? 'mb-7' : 'mt-4 sm:mt-8 mb-10 sm:mb-12')}>
          {!urlQuery && (
            <header className="text-center mb-6 sm:mb-7 space-y-2.5">
              <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight brand-gradient">
                LibreTV
              </h1>
              <p className="text-xs sm:text-sm text-muted tracking-wide">
                自由聚合影视搜索 · 无广告 · 纯净观影体验
              </p>
            </header>
          )}
          {urlQuery && <h1 className="sr-only">LibreTV 视频搜索</h1>}

          <div ref={searchHistory.containerRef} className="relative w-full max-w-2xl">
            <form
              className="w-full"
              onSubmit={(e) => {
                e.preventDefault();
                runSearch(input);
              }}
            >
              <div
                className={cn(
                  'flex items-center min-h-[3.25rem] pl-4 pr-1.5 py-1.5 border shadow-soft-card dark:shadow-cinema-card',
                  'transition-all duration-200',
                  searchHistory.visible
                    ? 'rounded-t-2xl rounded-b-none border-accent/80 border-b-line bg-surface-raised'
                    : 'rounded-2xl border-line/90 bg-surface/90 dark:bg-chip/80 backdrop-blur-md hover:border-muted/50 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25 focus-within:bg-surface-raised'
                )}
              >
                <Icon name="search" className="w-[18px] h-[18px] text-faint shrink-0 mr-3" />
                <input
                  ref={inputRef}
                  className="flex-1 min-w-0 pr-2 bg-transparent text-sm sm:text-[15px] text-content placeholder:text-faint focus:outline-none"
                  placeholder="搜索电影、剧集、动漫、综艺..."
                  value={input}
                  maxLength={100}
                  onChange={(e) => {
                    setInput(e.target.value);
                    searchHistory.resetActive();
                  }}
                  onFocus={searchHistory.onFocus}
                  onKeyDown={(e) => searchHistory.onKeyDown(e, pickHistory)}
                  role="combobox"
                  aria-label="搜索影片"
                  aria-expanded={searchHistory.visible}
                  aria-controls="home-search-history"
                  aria-autocomplete="list"
                  aria-activedescendant={
                    searchHistory.visible && searchHistory.activeIndex >= 0
                      ? `home-search-history-${searchHistory.activeIndex}`
                      : undefined
                  }
                />
                {input ? (
                  <button
                    type="button"
                    className="shrink-0 mr-1.5 p-1.5 rounded-full text-faint hover:text-content hover:bg-hover transition-colors"
                    onClick={() => {
                      setInput('');
                      searchHistory.resetActive();
                      inputRef.current?.focus();
                    }}
                    aria-label="清空"
                  >
                    <Icon name="close" className="w-4 h-4" />
                  </button>
                ) : (
                  <kbd className="hidden sm:inline-flex kbd mr-2 text-faint" title="按 / 快捷键聚焦搜索">
                    /
                  </kbd>
                )}
                <button
                  type="submit"
                  className="btn-primary shrink-0 h-9 px-4 sm:px-5 rounded-xl text-sm font-semibold shadow-sm"
                >
                  搜索
                </button>
              </div>
            </form>

            {searchHistory.visible && (
              <SearchHistoryDropdown
                id="home-search-history"
                matches={searchHistory.matches}
                activeIndex={searchHistory.activeIndex}
                onPick={pickHistory}
                onRemove={searchHistory.remove}
                onClearAll={searchHistory.clearAll}
              />
            )}
          </div>

          {/* 源状态快捷条（仅未搜索首屏展示） */}
          {!urlQuery && (
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => requestOpenSettings('vod')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1 border transition-colors',
                  selectedSources.length > 0
                    ? 'border-line/70 bg-chip/50 text-muted hover:border-accent/40 hover:text-content'
                    : 'border-warning/35 bg-warning/10 text-warning hover:bg-warning/15'
                )}
              >
                <span
                  className={cn(
                    'w-1.5 h-1.5 rounded-full',
                    selectedSources.length > 0 ? 'bg-success' : 'bg-warning'
                  )}
                  aria-hidden
                />
                {selectedSources.length > 0
                  ? `已就绪 ${selectedSources.length} 个点播源`
                  : customAPIs.length + envSources.length > 0
                    ? '点播源未勾选 · 点击管理'
                    : '尚未配置点播源 · 点击添加'}
              </button>
            </div>
          )}
        </section>

        {/* 搜索结果 */}
        {urlQuery && (
          <section aria-label="搜索结果" className="mb-10">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-line/60">
              <h2 className="flex flex-wrap items-center gap-2 text-sm text-muted">
                <span>
                  “<span className="font-semibold text-content">{urlQuery}</span>” 的搜索结果
                </span>
                {isSearching ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-2.5 py-0.5 text-xs text-accent tabular-nums">
                    <Spinner size="sm" />
                    已就绪 {streamedOutcomes.length}/{selectedSources.length} 个源…
                  </span>
                ) : (
                  searchQuery.data && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-chip border border-line/70 px-2.5 py-0.5 text-xs text-faint tabular-nums">
                      {groups.length} 部影片 · {list.length} 条来源
                      {failures.length > 0 && ` · ${failures.length} 源失败`}
                    </span>
                  )
                )}
              </h2>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => {
                  setInput('');
                  router.push('/', { scroll: false });
                }}
              >
                返回推荐
              </button>
            </div>

            {failures.length > 0 && (
              <div className="mb-3 text-xs bg-chip/70 border border-line/70 rounded-xl px-3.5 py-2.5 flex flex-wrap gap-x-3 gap-y-1">
                <span className="text-faint font-medium">{isSearching ? '以下源暂时无响应：' : '部分点播源请求失败：'}</span>
                {failures.map((f) => (
                  <span key={f.sourceKey} className={f.timedOut ? 'text-warning' : 'text-faint'}>
                    {f.timedOut ? '⏱' : '✗'} {sourceName(f.sourceKey)}
                    {f.timedOut ? ' 超时' : ''}
                  </span>
                ))}
              </div>
            )}

            {offSubscriptionSources.length > 0 && (
              <div className="mb-3 text-xs text-faint bg-chip/70 border border-line/70 rounded-xl px-3.5 py-2.5">
                {offSubscriptionSources.length} 个源所属的订阅已停用，未参与本次搜索（在设置 → 数据源订阅中可重新启用）：
                {offSubscriptionSources.map((key) => sourceName(key)).join('、')}
              </div>
            )}

            {selectedSources.length === 0 ? (
              <NoSourceGuide hasSources={customAPIs.length > 0 || envSources.length > 0} />
            ) : list.length > 0 ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 items-start">
                  {visibleGroups.map((group) => (
                    <AggregatedCard
                      key={group.key}
                      group={group}
                      sources={selectedSources}
                      onOpen={(item) => setDetailItem(item)}
                    />
                  ))}
                </div>
                {groups.length > visibleCount && (
                  <div className="flex justify-center mt-6">
                    <button
                      className="btn-ghost"
                      onClick={() => setVisibleCount((v) => v + RESULT_PAGE_SIZE)}
                    >
                      加载更多（还有 {groups.length - visibleCount} 部）
                    </button>
                  </div>
                )}
              </>
            ) : isSearching ? (
              <ResultsSkeleton />
            ) : (
              <EmptyState
                icon="search"
                title="没有找到匹配的结果"
                description="请尝试其他关键词，或在设置中启用更多点播源"
                action={
                  <button className="btn-ghost btn-sm" onClick={() => requestOpenSettings('vod')}>
                    管理点播源
                  </button>
                }
                className="!py-14"
              />
            )}
          </section>
        )}

        {/* 首页推荐（有搜索时隐藏） */}
        {!urlQuery && (
          <RecommendSection
            onPick={(title) => {
              setInput(title);
              runSearch(title);
            }}
          />
        )}
      </main>

      <DetailModal item={detailItem} onClose={() => setDetailItem(null)} />
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="card flex h-[168px] overflow-hidden">
          <div className="w-[104px] sm:w-[116px] shrink-0 skeleton" />
          <div className="flex-1 p-3 space-y-2.5">
            <div className="h-4 w-3/4 rounded-md skeleton" />
            <div className="flex gap-1.5">
              <div className="h-4 w-12 rounded-full skeleton" />
              <div className="h-4 w-10 rounded-full skeleton" />
            </div>
            <div className="h-3 w-full rounded-md skeleton" />
            <div className="h-3 w-2/3 rounded-md skeleton" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** 无点播源 / 未勾选点播源时的引导 */
function NoSourceGuide({ hasSources = false }: { hasSources?: boolean }) {
  return (
    <div className="border border-dashed border-line/80 bg-card/60 rounded-2xl p-8 sm:p-10 text-center max-w-xl mx-auto">
      <div className="w-12 h-12 mx-auto mb-3.5 rounded-2xl bg-accent/15 text-accent flex items-center justify-center">
        <Icon name="link" className="w-6 h-6" />
      </div>
      <h3 className="text-base font-semibold text-content mb-2">
        {hasSources ? '尚未勾选点播源' : '先添加一个点播源'}
      </h3>
      <p className="text-sm text-muted leading-relaxed">
        {hasSources ? (
          <>在设置中勾选要参与搜索的点播源，保存后即可重新搜索。</>
        ) : (
          <>
            LibreTV 不内置任何采集站。你可以手动添加 Apple CMS 接口（如{' '}
            <code className="text-accent text-xs font-mono">https://example.com/api.php/provide/vod</code>），
            或通过远程订阅链接一键导入。
          </>
        )}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        <button type="button" className="btn-primary" onClick={() => requestOpenSettings('vod')}>
          <Icon name="plus" className="w-4 h-4" />
          {hasSources ? '前往勾选点播源' : '添加点播源'}
        </button>
        {!hasSources && (
          <button type="button" className="btn-ghost" onClick={() => requestOpenSettings('subs')}>
            导入数据源订阅
          </button>
        )}
      </div>
    </div>
  );
}
