'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { DoubanItem } from '@/lib/types';
import { activeDoubanDataRoute } from '@/lib/douban-proxy';
import {
  MOVIE_TAGS,
  TV_TAGS,
  normalizeDoubanCategories,
  type DoubanCategory,
} from '@/lib/douban-categories';
import { mergeRecommendationPages, nextRecommendationOffset, RECOMMEND_PAGE_SIZE } from '@/lib/recommendation-pages';
import { DoubanCard } from './video-card';
import { Icon } from './icon';
import { EmptyState } from './states';

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const RECOMMEND_SOURCES: { id: 'douban' | 'hot-list' | 'bangumi'; label: string }[] = [
  { id: 'douban', label: '豆瓣精选' },
  { id: 'hot-list', label: '影视榜单' },
  { id: 'bangumi', label: '新番放送' },
];

const POSTER_GRID_CLASS = 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4';

/** 先恢复本机偏好，避免刷新时向未选中的默认线路多发一次请求。 */
export function RecommendSection({ onPick }: { onPick: (title: string) => void }) {
  const hydrated = useSyncExternalStore(useAppStore.persist.onFinishHydration, useAppStore.persist.hasHydrated, () => false);
  const doubanEnabled = useAppStore((s) => s.doubanEnabled);
  const recommendSource = useAppStore((s) => s.recommendSource);
  const updateSettings = useAppStore((s) => s.updateSettings);

  if (!hydrated || !doubanEnabled) return null;

  return (
    <section aria-label="首页推荐" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-accent/15 text-accent">
            <Icon name="sparkles" className="w-4 h-4" />
          </span>
          <h2 className="text-base font-semibold tracking-tight text-content">精选推荐</h2>
        </div>

        {/* 快速切换推荐数据源（与设置中的偏好保持同步） */}
        <div
          role="tablist"
          aria-label="推荐数据源"
          className="inline-flex items-center gap-0.5 rounded-full bg-chip/85 border border-line/70 p-1"
        >
          {RECOMMEND_SOURCES.map((src) => {
            const active = recommendSource === src.id;
            return (
              <button
                key={src.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={cn(
                  'px-3 py-1 rounded-full text-xs font-medium transition-all duration-150',
                  active
                    ? 'bg-surface-raised text-content shadow-sm ring-1 ring-line/80'
                    : 'text-muted hover:text-content'
                )}
                onClick={() => updateSettings({ recommendSource: src.id })}
              >
                {src.label}
              </button>
            );
          })}
        </div>
      </div>

      {recommendSource === 'bangumi' ? (
        <BangumiView onPick={onPick} />
      ) : recommendSource === 'hot-list' ? (
        <HotListView onPick={onPick} />
      ) : (
        <DoubanView onPick={onPick} />
      )}
    </section>
  );
}

/**
 * 豆瓣推荐：影视切换 + 标签筛选；设置里配置了自定义栏目时改为按栏目切换。
 * 首批 50 条，滚动接近列表末尾时获取下一批真实数据；分类之间隔离缓存。
 * 空页/完全重复页停止；下一页失败时保留现有卡片，用户可以重试。
 */
function DoubanView({ onPick }: { onPick: (title: string) => void }) {
  const route = activeDoubanDataRoute(useAppStore((s) => s.doubanDataProxy));
  const rawCategories = useAppStore((s) => s.doubanCategories);
  // 编辑中的空名称/空标签条目不会进入首页；填完即自动生效
  const categories = useMemo(() => normalizeDoubanCategories(rawCategories), [rawCategories]);
  const custom = categories.length > 0;
  const first = categories[0];
  const [activeId, setActiveId] = useState<string | null>(first?.id ?? null);
  const [type, setType] = useState<'movie' | 'tv'>(first?.type ?? 'movie');
  const [tag, setTag] = useState(first?.tag ?? '热门');
  const loadMoreRef = useRef<HTMLDivElement>(null);

  // 设置里增删/重排栏目后，保证当前选中项仍然有效（失效则回到第一个）
  useEffect(() => {
    if (!custom) {
      if (activeId !== null) setActiveId(null);
      return;
    }
    if (!categories.some((c) => c.id === activeId)) {
      const next = categories[0];
      setActiveId(next.id);
      setType(next.type);
      setTag(next.tag);
    }
  }, [custom, categories, activeId]);

  const query = useInfiniteQuery({
    queryKey: ['douban-scroll', type, tag, RECOMMEND_PAGE_SIZE, route],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => api.douban(type, tag, pageParam, RECOMMEND_PAGE_SIZE, route, signal),
    getNextPageParam: (last, pages, offset) => nextRecommendationOffset(last, pages, offset),
    retry: false,
  });

  const tags = type === 'movie' ? MOVIE_TAGS : TV_TAGS;
  const items = useMemo(() => mergeRecommendationPages(query.data?.pages ?? []), [query.data]);
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = query;

  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target || !hasNextPage || isFetching || isFetchNextPageError || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage({ cancelRefetch: false });
    }, { rootMargin: '600px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasNextPage, isFetching, isFetchNextPageError, fetchNextPage, type, tag]);

  const switchType = (t: 'movie' | 'tv') => {
    if (t === type) return;
    setType(t);
    setTag('热门');
  };

  const selectCategory = (c: DoubanCategory) => {
    if (c.id === activeId) return;
    setActiveId(c.id);
    setType(c.type);
    setTag(c.tag);
  };

  return (
    <div aria-label="影视推荐">
      <div className="flex flex-wrap items-center gap-2 mb-5">
        {!custom && (
          <div className="inline-flex bg-chip/85 border border-line/70 rounded-full p-0.5 mr-1">
            <TypeButton active={type === 'movie'} onClick={() => switchType('movie')}>
              电影
            </TypeButton>
            <TypeButton active={type === 'tv'} onClick={() => switchType('tv')}>
              剧集
            </TypeButton>
          </div>
        )}

        {custom ? (
          <div className="flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <ChipButton key={c.id} active={c.id === activeId} onClick={() => selectCategory(c)}>
                {c.name}
              </ChipButton>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((t) => (
              <ChipButton key={t} active={t === tag} onClick={() => setTag(t)}>
                {t}
              </ChipButton>
            ))}
          </div>
        )}
      </div>

      {query.isError && items.length === 0 ? (
        <EmptyState
          icon="alert"
          title="推荐内容加载失败"
          description="请稍后重试，或切换推荐数据源 / 豆瓣代理线路"
          action={
            <button className="btn-ghost btn-sm" onClick={() => void query.refetch()}>
              重试加载
            </button>
          }
        />
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : items.length === 0 ? (
        <EmptyState variant="plain" title="该分类暂无推荐内容" />
      ) : (
        <div data-recommendation-grid className={POSTER_GRID_CLASS}>
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} doubanPoster onClick={() => onPick(item.title)} />
          ))}
        </div>
      )}
      {items.length > 0 && (
        <div ref={loadMoreRef} data-recommendation-more className="text-center text-xs text-faint py-8">
          {query.isFetchingNextPage ? (
            <p role="status">正在加载更多推荐...</p>
          ) : query.isFetchNextPageError ? (
            <div role="status" className="space-y-2">
              <p>加载更多失败，已加载内容仍可浏览</p>
              <button className="btn-ghost btn-sm" onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>
                重试加载更多
              </button>
            </div>
          ) : query.hasNextPage ? (
            <button className="btn-ghost btn-sm" onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>
              加载更多
            </button>
          ) : (
            <p role="status" className="inline-flex items-center gap-2">
              <span className="h-px w-8 bg-line" />
              已显示全部 {items.length} 部推荐
              <span className="h-px w-8 bg-line" />
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Bangumi 每日放送：星期筛选，一次拉全量无分页 */
function BangumiView({ onPick }: { onPick: (title: string) => void }) {
  const [weekday, setWeekday] = useState<number | 'all'>('all');

  const query = useQuery({
    queryKey: ['bangumi-calendar'],
    queryFn: ({ signal }) => api.bangumiCalendar(signal),
  });

  let items: DoubanItem[] = [];
  if (query.data) {
    items = weekday === 'all'
      ? query.data.days.flatMap((d) => d.items)
      : (query.data.days.find((d) => d.weekday === weekday)?.items ?? []);
  }

  return (
    <div aria-label="新番放送推荐">
      <div className="flex flex-wrap gap-1.5 mb-5">
        <ChipButton active={weekday === 'all'} onClick={() => setWeekday('all')}>
          全部
        </ChipButton>
        {WEEKDAYS.map((name, i) => (
          <ChipButton key={name} active={weekday === i + 1} onClick={() => setWeekday(i + 1)}>
            {name}
          </ChipButton>
        ))}
      </div>

      {query.isError ? (
        <EmptyState
          icon="alert"
          title="新番放送加载失败"
          description="可稍后重试，或切换其他推荐数据源"
          action={
            <button className="btn-ghost btn-sm" onClick={() => void query.refetch()}>
              重试加载
            </button>
          }
        />
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : (
        <div className={POSTER_GRID_CLASS}>
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} onClick={() => onPick(item.title)} />
          ))}
        </div>
      )}
    </div>
  );
}

const HOT_LISTS = [
  { id: 'douban_movie_weekly', label: '电影周榜' },
  { id: 'douban_tv_chinese', label: '国产剧周榜' },
  { id: 'douban_tv_global', label: '海外剧周榜' },
  { id: 'douban_show_chinese', label: '国内综艺' },
  { id: 'douban_show_global', label: '海外综艺' },
  { id: 'baidu_teleplay', label: '百度热播剧' },
];

/** 影视热榜：豆瓣五个周榜 + 百度热播剧，chips 切换 */
function HotListView({ onPick }: { onPick: (title: string) => void }) {
  const [listId, setListId] = useState(HOT_LISTS[0].id);
  const preference = useAppStore((s) => s.doubanDataProxy);
  const route = listId === 'baidu_teleplay' ? undefined : activeDoubanDataRoute(preference);

  const query = useQuery({
    queryKey: ['hot-list', listId, route],
    queryFn: ({ signal }) => api.hotList(listId, route, signal),
  });

  const items = query.data?.items ?? [];

  return (
    <div aria-label="影视榜单推荐">
      <div className="flex flex-wrap gap-1.5 mb-5">
        {HOT_LISTS.map((l) => (
          <ChipButton key={l.id} active={listId === l.id} onClick={() => setListId(l.id)}>
            {l.label}
          </ChipButton>
        ))}
      </div>

      {query.isError ? (
        <EmptyState
          icon="alert"
          title="榜单加载失败"
          description="可稍后重试，或切换其他榜单 / 豆瓣代理线路"
          action={
            <button className="btn-ghost btn-sm" onClick={() => void query.refetch()}>
              重试加载
            </button>
          }
        />
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : (
        <div className={POSTER_GRID_CLASS}>
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} doubanPoster={listId !== 'baidu_teleplay'} onClick={() => onPick(item.title)} />
          ))}
        </div>
      )}
    </div>
  );
}

function GridSkeleton() {
  return (
    <div className={POSTER_GRID_CLASS}>
      {Array.from({ length: 12 }).map((_, i) => (
        <div key={i}>
          <div className="aspect-[2/3] rounded-xl skeleton" />
          <div className="h-3.5 w-4/5 mt-2.5 rounded-md skeleton" />
        </div>
      ))}
    </div>
  );
}

function ChipButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      className={cn(
        'px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-150 border',
        active
          ? 'bg-accent text-on-accent border-accent shadow-sm'
          : 'bg-chip/70 text-muted border-line/70 hover:text-content hover:bg-hover hover:border-line'
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function TypeButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      className={cn(
        'px-3.5 py-1 rounded-full text-xs font-medium transition-all duration-150',
        active ? 'bg-accent text-on-accent shadow-sm' : 'text-muted hover:text-content'
      )}
      onClick={onClick}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}
