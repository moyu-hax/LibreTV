'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
// 播放器（artplayer + hls.js）按需加载：拆出独立 chunk，不占首屏 First Load JS
const PlayerShell = dynamic(() => import('@/components/player-shell').then((m) => m.PlayerShell), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center">
      <Spinner size="lg" />
    </div>
  ),
});
import { EmptyState, LoadingState, Spinner } from '@/components/states';
import { SourcePanel } from '@/components/source-panel';
import { SkipMarkPanel } from '@/components/skip-mark-panel';
import { DanmakuPanel } from '@/components/danmaku-panel';
import { VideoEnhancePanel } from '@/components/video-enhance-panel';
import { isEnhanceActive, presetLabelOf } from '@/lib/video-enhance';
import { useDanmakuProfile } from '@/lib/danmaku-profile';
import type { DanmakuSelection } from '@/lib/types';
import {
  endingTailSeconds,
  skipMarkKey,
  validateSegment,
  withEndingTail,
  type SkipSegment,
} from '@/lib/skip-marks';
import type { PlayerSkipApi } from '@/components/player-shell';
import { useToast } from '@/components/toast';
import { enqueueDownload } from '@/components/download-manager';
import { Icon } from '@/components/icon';
import { Switch } from '@/components/settings-shared';
import { useAuth } from '@/components/auth';
import { resolveSource, useAppStore } from '@/lib/store';
import { isQualityEntryFresh, qualityKey } from '@/lib/quality';
import {
  clearProgress,
  progressKeyOf,
  saveProgress,
  updateHistoryProgress,
  upsertHistory,
  db,
} from '@/lib/db';
import { cn, formatTime } from '@/lib/utils';

/**
 * 播放页（唯一入口，替代旧版 watch.html → player.html 跳转链）。
 * 状态全部由 URL 驱动：/watch?source=xx&id=..&index=..&title=..
 * 集数列表由服务端详情接口获取；进度与历史走 IndexedDB。
 */
export default function WatchPage() {
  return (
    <Suspense>
      <WatchContent />
    </Suspense>
  );
}

function WatchContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const store = useAppStore();
  const { verified } = useAuth();
  const { toast } = useToast();

  const sourceKey = searchParams.get('source') || '';
  const vodId = searchParams.get('id') || '';
  const directUrl = searchParams.get('url') || '';
  const titleParam = searchParams.get('title') || '';
  const indexParam = parseInt(searchParams.get('index') || '0', 10) || 0;

  const [reversed, setReversed] = useState(false);
  const [skipPanelOpen, setSkipPanelOpen] = useState(false);
  const [danmakuOpen, setDanmakuOpen] = useState(false);
  const [enhanceOpen, setEnhanceOpen] = useState(false);
  const [manualMatches, setManualMatches] = useState<Record<string, DanmakuSelection | undefined>>({});
  // 播放器对外暴露的精确时间读取接口（「记录当前」用），随播放器卸载置空
  const playerApiRef = useRef<PlayerSkipApi | null>(null);
  // 播放框：小屏「跳过标记」抽屉要按它的底边算剩余高度，避免压住画面
  const playerFrameRef = useRef<HTMLDivElement | null>(null);
  const sourcePanelRef = useRef<HTMLDivElement | null>(null);
  const [sheetMaxHeight, setSheetMaxHeight] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (!skipPanelOpen) return;
    const measure = () => {
      // 桌面端抽屉贴右侧、整屏高，不受播放器位置影响
      if (window.matchMedia('(min-width: 1024px)').matches) {
        setSheetMaxHeight(undefined);
        return;
      }
      const box = playerFrameRef.current?.getBoundingClientRect();
      if (!box) {
        setSheetMaxHeight(undefined);
        return;
      }
      const viewport = window.visualViewport?.height ?? window.innerHeight;
      const room = viewport - box.bottom - 12;
      // 不超过视口 60%；矮窗下最多压到 160px，再小就没法用了
      setSheetMaxHeight(Math.round(Math.max(160, Math.min(viewport * 0.6, room))));
    };
    measure();
    // 只在打开与尺寸变化时测：跟着滚动实时改高度会让抽屉边滚边长，很晃
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, [skipPanelOpen]);

  const source = resolveSource(store, sourceKey, {
    url: searchParams.get('sourceUrl') || undefined,
    detail: searchParams.get('detail') || undefined,
  });

  // 详情查询：无 id（纯直连链接分享）时跳过
  const detailQuery = useQuery({
    queryKey: ['detail', sourceKey, vodId, source?.url],
    queryFn: ({ signal }) => api.detail(vodId, source!, signal),
    enabled: Boolean(source && vodId && verified),
    staleTime: 5 * 60_000,
  });

  const episodes = useMemo(() => detailQuery.data?.episodes ?? [], [detailQuery.data]);
  const videoTitle = titleParam || detailQuery.data?.videoInfo?.title || '未知视频';

  // 当前播放地址：优先取剧集列表中的当前集，其次直连 URL 参数
  const currentUrl = useMemo(() => {
    if (episodes.length > 0) {
      const idx = Math.min(Math.max(indexParam, 0), episodes.length - 1);
      return episodes[idx] || directUrl;
    }
    return directUrl;
  }, [episodes, indexParam, directUrl]);

  const currentIndex = useMemo(() => {
    if (episodes.length > 0) return Math.min(Math.max(indexParam, 0), episodes.length - 1);
    return indexParam;
  }, [episodes, indexParam]);

  const waitingForDetail = Boolean(vodId) && detailQuery.isPending;
  const danmakuTitle = detailQuery.data?.videoInfo.title || titleParam;
  const danmakuYear = detailQuery.data?.videoInfo.year || '';
  const danmakuEpisode = currentIndex + 1;
  const { config: danmakuConfig, revision } = useDanmakuProfile();
  const danmakuScope = JSON.stringify([revision, sourceKey, vodId || directUrl, currentIndex]);
  const manual = manualMatches[danmakuScope];
  const danmakuShowing = store.danmaku.enabled && store.danmaku.visible;
  const canLoadDanmaku = Boolean(store.danmaku.enabled && currentUrl && source && verified && !waitingForDetail && (manual || danmakuTitle));
  const danmakuQuery = useQuery({
    // 关闭、换集或改匹配都脱离旧请求。仅隐藏弹幕时保留数据与当前查询。
    queryKey: canLoadDanmaku ? ['danmaku', revision, danmakuTitle, danmakuYear, danmakuEpisode, manual?.episodeId ?? 'auto'] : ['danmaku', 'off'],
    queryFn: ({ signal }) => api.danmaku(danmakuTitle, danmakuYear, danmakuEpisode, danmakuConfig, signal, manual),
    enabled: canLoadDanmaku, staleTime: 30 * 60_000, retry: false,
  });
  const match = danmakuQuery.data?.match;
  const commentCount = match ? danmakuQuery.data?.comments.length : undefined;
  const danmakuStatus = danmakuQuery.isFetching ? (manual ? '正在加载所选弹幕…' : `正在匹配第 ${danmakuEpisode} 集弹幕…`)
    : danmakuQuery.isError ? danmakuQuery.error.message : waitingForDetail ? '正在读取剧集信息…'
    : !manual && !danmakuTitle ? '缺少片名，可手动匹配' : match ? `${match.title} · ${match.episode}` : '未匹配到本集弹幕';

  // 跳过片段按剧名记忆：换集不变，换源到同名资源也能命中。
  // 标题缺失（直连链接）时退回 source:vodId，至少保证本源本片可用。
  const skipMarkFallback = `${sourceKey}:${vodId || currentUrl}`;
  const markKey = useMemo(
    () => skipMarkKey(videoTitle, skipMarkFallback),
    [videoTitle, skipMarkFallback]
  );
  const skipMark = store.skipMarks[markKey];
  const markedCount = skipMark?.segments.length ?? 0;

  // 中段两步态的起点：页面层持有，面板按钮与 Shift+S/E 共用同一份状态
  const [pendingStart, setPendingStart] = useState<number | null>(null);
  // 换集清空中段两步态：起点属于上一集，不能和新集的位置拼成区间
  useEffect(() => setPendingStart(null), [sourceKey, vodId, currentIndex]);

  const goEpisode = useCallback(
    (index: number) => {
      const sp = new URLSearchParams(searchParams.toString());
      sp.set('index', String(index));
      sp.set('url', episodes[index] || directUrl);
      sp.delete('position');
      router.replace(`/watch?${sp.toString()}`, { scroll: false });
    },
    [router, searchParams, episodes, directUrl]
  );

  // 进度恢复优先级：URL position 参数 > IndexedDB 记录
  const getRestorePosition = useCallback(async () => {
    const urlPos = parseInt(searchParams.get('position') || '0', 10) || 0;
    if (urlPos > 0) return urlPos;
    if (!vodId) return 0;
    const entry = await db.progress.get(progressKeyOf(sourceKey, vodId, currentIndex));
    return entry?.position ?? 0;
  }, [searchParams, sourceKey, vodId, currentIndex]);

  // 写入观看历史（进入页面即记录，进度后续增量更新）
  useEffect(() => {
    if (!verified || !sourceKey || !currentUrl) return;
    const timer = setTimeout(() => {
      upsertHistory({
        sourceKey,
        sourceUrl: source?.url,
        vodId: vodId || currentUrl,
        title: videoTitle,
        pic: detailQuery.data?.videoInfo?.cover,
        episodeIndex: currentIndex,
        totalEpisodes: episodes.length,
        playbackPosition: 0,
        duration: 0,
        timestamp: Date.now(),
      }).catch(() => {});
    }, 2000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verified, sourceKey, vodId, currentIndex, videoTitle, currentUrl]);

  // 播放中与暂停时的进度落盘逻辑一致，共用同一回调
  const handleProgress = useCallback(
    (position: number, duration: number) => {
      if (vodId) {
        saveProgress(sourceKey, vodId, currentIndex, position, duration).catch(() => {});
        updateHistoryProgress(sourceKey, vodId || currentUrl, position, duration).catch(() => {});
      }
    },
    [sourceKey, vodId, currentIndex, currentUrl]
  );

  // 自动连播的 800ms 延迟切集要在卸载时取消，避免离开页面后跳转
  const autoNextTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (autoNextTimer.current) clearTimeout(autoNextTimer.current);
  }, []);

  const handleEnded = useCallback(() => {
    if (vodId) clearProgress(sourceKey, vodId, currentIndex).catch(() => {});
    if (store.autoplayNext && currentIndex < episodes.length - 1) {
      autoNextTimer.current = setTimeout(() => goEpisode(currentIndex + 1), 800);
    }
  }, [store.autoplayNext, currentIndex, episodes.length, goEpisode, sourceKey, vodId]);

  // 快捷键（Shift+I/O/S/E）记录片段：校验后写入
  const handleRecordSegment = useCallback(
    (raw: SkipSegment) => {
      const duration = playerApiRef.current?.getDuration() ?? 0;
      const existing = useAppStore.getState().skipMarks[markKey]?.segments ?? [];
      // 与面板同一套规则：片尾写入前先换算成「距结尾多长」，跨集才能各自倒算起点
      const segment = withEndingTail(raw, duration);
      const error = validateSegment(segment, duration, existing);
      if (error) {
        toast(error, 'error');
        return;
      }
      useAppStore.getState().setSkipMark(markKey, [...existing, segment]);
      const label =
        segment.type === 'opening' ? '片头结束' : segment.type === 'ending' ? '片尾开始' : '中段片段';
      const tail = endingTailSeconds(segment);
      // 中段命中时的表现取决于全局「自动跳过片段」，记完就说清楚，避免"标了却没反应"
      const hint =
        segment.type === 'middle'
          ? useAppStore.getState().autoSkipSegments
            ? '，命中时将自动跳过'
            : '，命中时显示跳过按钮'
          : segment.type === 'ending' && tail !== null
            ? `，最后 ${formatTime(tail)} 会被跳过（各集按本集时长倒算起点）`
            : '';
      toast(`已记录${label}${hint}`, 'success');
    },
    [markKey, toast]
  );

  // Alt+←/→ 集数切换快捷键
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.key === 'ArrowLeft' && currentIndex > 0) {
        e.preventDefault();
        goEpisode(currentIndex - 1);
      } else if (e.key === 'ArrowRight' && currentIndex < episodes.length - 1) {
        e.preventDefault();
        goEpisode(currentIndex + 1);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [currentIndex, episodes.length, goEpisode]);

  const orderedEpisodes = reversed ? [...episodes].map((_, i) => episodes.length - 1 - i) : episodes.map((_, i) => i);

  if (!verified) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <p className="text-faint text-sm">等待访问验证...</p>
      </div>
    );
  }

  if (!source) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="card p-8 text-center max-w-md w-full">
          <div className="w-12 h-12 mx-auto mb-3.5 rounded-2xl bg-danger/15 text-danger flex items-center justify-center">
            <Icon name="alert" className="w-6 h-6" />
          </div>
          <h1 className="text-base font-semibold text-content mb-2">点播源不存在</h1>
          <p className="text-sm text-muted mb-5 leading-relaxed">
            该视频来自点播源「{sourceKey}」，但它可能已被删除。请在设置中重新添加后重试。
          </p>
          <Link href="/" className="btn-primary">返回首页</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-40 glass-bar">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-[3.75rem] flex items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-0.5 rounded-full bg-chip/75 border border-line/70 p-0.5 shrink-0">
            <BackButton />
            <HomeButton />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-sm sm:text-base font-semibold text-content truncate">{videoTitle}</h1>
              {episodes.length > 0 && (
                <span className="hidden sm:inline-flex shrink-0 tag bg-accent/15 text-accent tabular-nums">
                  第 {currentIndex + 1}/{episodes.length} 集
                </span>
              )}
            </div>
            <p className="text-xs text-faint truncate">
              {source.name}
              {episodes.length > 0 && <span className="sm:hidden"> · 第 {currentIndex + 1}/{episodes.length} 集</span>}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              className="btn-ghost btn-sm"
              onClick={() => {
                if (!currentUrl) return;
                enqueueDownload({
                  url: currentUrl,
                  title: `${videoTitle}${episodes.length > 1 ? ` 第${currentIndex + 1}集` : ''}`,
                  format: 'MP4',
                });
              }}
            >
              <Icon name="download" className="w-4 h-4" />
              <span className="hidden sm:inline">下载本集</span>
              <span className="sr-only sm:hidden">下载本集</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-5">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4 sm:gap-5">
          <div className="min-w-0">
            <div
              ref={playerFrameRef}
              className="aspect-video bg-black rounded-2xl overflow-hidden ring-1 ring-line/70 dark:ring-white/10 shadow-2xl"
            >
              {currentUrl ? (
                <PlayerShell
                  url={currentUrl}
                  preferredRoute={(() => {
                    const entry = store.qualityMap[qualityKey(sourceKey, vodId, currentIndex)];
                    return entry?.playable && entry.playbackUrl === currentUrl && isQualityEntryFresh(entry) ? entry.route : undefined;
                  })()}
                  videoCorsApiUrl={store.videoCorsApiUrl}
                  videoCorsApiKey={store.videoCorsApiKey}
                  sourceReferer={source ? `${new URL(source.url).origin}/` : undefined}
                  p2pEnabled={store.p2pEnabled}
                  title={videoTitle}
                  comments={danmakuQuery.data?.comments}
                  danmakuControls={<>
                    <button type="button" className="dm-control w-8" aria-label="弹幕" aria-pressed={danmakuShowing}
                      title={danmakuShowing ? '关闭弹幕' : '开启弹幕'}
                      onClick={() => store.updateSettings({ danmaku: { ...store.danmaku, enabled: !danmakuShowing, visible: true } })}>
                      <span aria-hidden="true" className="dm-glyph">弹</span>
                    </button>
                    <button type="button" className="dm-control w-6" aria-label="弹幕设置" title="弹幕设置" aria-haspopup="dialog"
                      aria-expanded={danmakuOpen} onClick={() => setDanmakuOpen(true)}>
                      <Icon name="chevronDown" className="size-3.5 rotate-180" />
                    </button>
                  </>}
                  onOpenDanmaku={() => setDanmakuOpen(true)}
                  danmakuPanel={danmakuOpen && (
                    <DanmakuPanel key={danmakuScope} title={danmakuTitle} episode={danmakuEpisode} manual={manual}
                      status={danmakuStatus} count={commentCount}
                      loading={danmakuQuery.isFetching} canReload={canLoadDanmaku} onReload={() => void danmakuQuery.refetch()}
                      onMatch={(selection) => setManualMatches((prev) => ({ ...prev, [danmakuScope]: selection }))}
                      onClose={() => setDanmakuOpen(false)} />
                  )}
                  adFilter={store.adFilter}
                  autoplayNext={store.autoplayNext}
                  skipMark={skipMark}
                  autoSkipSegments={store.autoSkipSegments}
                  volumeBoost={store.volumeBoost}
                  miniProgressBar={store.miniProgressBar}
                  preferHighestQuality={store.preferHighestQuality}
                  playbackBufferMode={store.playbackBufferMode}
                  videoEnhance={store.videoEnhance}
                  enhanceOpen={enhanceOpen}
                  onEnhanceOpenChange={setEnhanceOpen}
                  pendingStart={pendingStart}
                  onPendingStart={setPendingStart}
                  onPlayerApi={(api) => { playerApiRef.current = api; }}
                  onRecordSegment={handleRecordSegment}
                  episodeKey={`${sourceKey}:${vodId}:${currentIndex}`}
                  nextUrl={currentIndex + 1 < episodes.length ? episodes[currentIndex + 1] : undefined}
                  nextEpisodeKey={currentIndex + 1 < episodes.length ? `${sourceKey}:${vodId}:${currentIndex + 1}` : undefined}
                  getRestorePosition={getRestorePosition}
                  onTimeUpdate={handleProgress}
                  onPause={handleProgress}
                  onEnded={handleEnded}
                  hasPrevEpisode={currentIndex > 0}
                  hasNextEpisode={episodes.length > 0 && currentIndex < episodes.length - 1}
                  onPrevEpisode={() => goEpisode(currentIndex - 1)}
                  onNextEpisode={() => goEpisode(currentIndex + 1)}
                  onQuality={(height, route) => {
                    if (!sourceKey || !vodId) return;
                    useAppStore.getState().setQuality({
                      [qualityKey(sourceKey, vodId, currentIndex)]: { height, from: 'play', playable: true, playbackUrl: currentUrl, route, timestamp: Date.now() },
                    });
                  }}
                  onRequestSwitchSource={(reason) => {
                    if (sourceKey && vodId) useAppStore.getState().setQuality({
                      [qualityKey(sourceKey, vodId, currentIndex)]: { from: 'play', playable: false, error: reason, timestamp: Date.now() },
                    });
                    sourcePanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-gradient-to-b from-neutral-950 to-black">
                  {detailQuery.isLoading ? (
                    <Spinner size="lg" tone="onDark" />
                  ) : (
                    <>
                      <div className="w-12 h-12 rounded-2xl bg-white/5 ring-1 ring-white/10 flex items-center justify-center text-white/50">
                        <Icon name="film" className="w-6 h-6" />
                      </div>
                      <p className="text-white/60 text-sm">
                        {detailQuery.isError ? '视频加载失败，请尝试切换其他资源' : '无可用播放地址'}
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* 影院操作条 */}
            <div className="mt-3.5 rounded-2xl bg-surface-raised/90 border border-line/80 px-3.5 py-2.5 flex flex-wrap items-center gap-2 shadow-soft-card dark:shadow-none">
              <div className="inline-flex items-center gap-1">
                <button
                  className="btn-ghost btn-sm"
                  disabled={currentIndex <= 0}
                  onClick={() => goEpisode(currentIndex - 1)}
                >
                  上一集
                </button>
                <button
                  className="btn-ghost btn-sm"
                  disabled={episodes.length === 0 || currentIndex >= episodes.length - 1}
                  onClick={() => goEpisode(currentIndex + 1)}
                >
                  下一集
                </button>
              </div>
              <button
                className={cn(
                  'btn-ghost btn-sm',
                  skipPanelOpen && '!border-accent/50 !bg-accent/10 !text-accent'
                )}
                aria-expanded={skipPanelOpen}
                aria-haspopup="dialog"
                onClick={() => setSkipPanelOpen((v) => !v)}
                title={
                  markedCount > 0
                    ? `本剧已标记 ${markedCount} 段${skipMark?.enabled === false ? '（本剧跳过已关闭）' : ''}`
                    : '标记片头 / 中段 / 片尾，供本剧各集自动跳过'
                }
              >
                跳过标记
                {markedCount > 0 && (
                  <span className="rounded-full bg-accent/15 text-accent px-1.5 text-[10px] font-semibold tabular-nums">
                    {markedCount}
                  </span>
                )}
                {markedCount > 0 && skipMark?.enabled === false && (
                  <span className="ml-0.5 inline-block size-1.5 rounded-full bg-faint" aria-label="本剧跳过已关闭" />
                )}
              </button>
              <button
                type="button"
                className={cn(
                  'btn-ghost btn-sm',
                  (enhanceOpen || isEnhanceActive(store.videoEnhance)) && '!border-accent/50 !bg-accent/10 !text-accent'
                )}
                aria-expanded={enhanceOpen}
                aria-haspopup="dialog"
                onClick={() => setEnhanceOpen((v) => !v)}
                title="调整清晰度策略与本地实时画质增强（锐化 / 对比度 / 饱和度）"
              >
                <Icon name="sparkles" className="w-3.5 h-3.5" />
                <span>
                  {isEnhanceActive(store.videoEnhance)
                    ? `画质 · ${presetLabelOf(store.videoEnhance)}`
                    : '画质增强'}
                </span>
              </button>
              <div className="ml-auto flex items-center gap-2 text-xs text-muted">
                <span>自动连播</span>
                <Switch
                  label="自动连播"
                  checked={store.autoplayNext}
                  onChange={(v) => store.updateSettings({ autoplayNext: v })}
                />
              </div>
            </div>

            {store.danmaku.enabled && currentUrl && (
              <div
                className="mt-2.5 flex items-center gap-2 rounded-xl border border-line/70 bg-chip/50 px-3 py-2 text-xs text-muted"
                role="status"
              >
                {danmakuQuery.isFetching ? (
                  <Spinner size="sm" />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" aria-hidden />
                )}
                <span className="min-w-0 break-words">
                  {manual && '手动匹配 · '}{danmakuStatus}
                  {commentCount !== undefined && !danmakuQuery.isFetching && !danmakuQuery.isError && (commentCount ? ` · ${commentCount} 条弹幕` : ' · 暂无弹幕')}
                </span>
              </div>
            )}

            <SkipMarkPanel
              open={skipPanelOpen}
              onClose={() => setSkipPanelOpen(false)}
              markKey={markKey}
              pendingStart={pendingStart}
              onPendingStart={setPendingStart}
              mobileMaxHeight={sheetMaxHeight}
              getPlayerClock={() => {
                const api = playerApiRef.current;
                if (!api) return null;
                return {
                  currentTime: api.getCurrentTime(),
                  duration: api.getDuration(),
                  seek: (s) => api.seek(s),
                  pause: () => api.pause(),
                  isPaused: () => api.isPaused(),
                };
              }}
            />
          </div>

          <aside className="space-y-4 min-w-0 h-fit">
            {source && vodId && verified && (
              <div ref={sourcePanelRef}>
                <SourcePanel currentTitle={videoTitle} currentSource={source} currentVodId={vodId} currentIndex={currentIndex} />
              </div>
            )}
            <section className="bg-surface-raised/90 border border-line/80 rounded-2xl p-4 shadow-soft-card dark:shadow-cinema-card" aria-label="剧集列表">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-content">剧集列表</h2>
                  {episodes.length > 0 && (
                    <span className="tag bg-chip border border-line/70 text-faint tabular-nums">
                      {episodes.length} 集
                    </span>
                  )}
                </div>
                {episodes.length > 1 && (
                  <button
                    className="btn-ghost btn-sm shrink-0"
                    onClick={() => setReversed((v) => !v)}
                    aria-label={reversed ? '切换为正序排列' : '切换为倒序排列'}
                    title="调整剧集列表的排列顺序"
                  >
                    <Icon
                      name="arrowDown"
                      className={cn('w-3.5 h-3.5 transition-transform duration-200', reversed && 'rotate-180')}
                    />
                    {reversed ? '正序' : '倒序'}
                  </button>
                )}
              </div>
              {episodes.length === 0 ? (
                detailQuery.isLoading ? (
                  <LoadingState />
                ) : (
                  <EmptyState variant="plain" title={detailQuery.isError ? '获取剧集失败' : '暂无剧集信息'} />
                )
              ) : (
                <div className="grid grid-cols-5 sm:grid-cols-8 lg:grid-cols-4 gap-2 max-h-[60vh] overflow-y-auto scrollbar-thin pr-1">
                  {orderedEpisodes.map((realIndex) => (
                    <EpisodeButton
                      key={realIndex}
                      index={realIndex}
                      active={realIndex === currentIndex}
                      onClick={() => goEpisode(realIndex)}
                    />
                  ))}
                </div>
              )}
              <div className="hidden md:flex flex-wrap items-center gap-x-2.5 gap-y-1.5 mt-4 pt-3 border-t border-line/60 text-[11px] text-faint">
                <span className="inline-flex items-center gap-1"><kbd className="kbd">Space</kbd> 播放</span>
                <span className="inline-flex items-center gap-1"><kbd className="kbd">←/→</kbd> 5s</span>
                <span className="inline-flex items-center gap-1"><kbd className="kbd">F</kbd> 全屏</span>
                <span className="inline-flex items-center gap-1"><kbd className="kbd">Alt+←/→</kbd> 换集</span>
              </div>
            </section>
          </aside>
        </div>
      </main>

      {!currentUrl && enhanceOpen && (
        <VideoEnhancePanel
          hlsLevels={[]}
          selectedLevel={-1}
          onSelectLevel={() => {}}
          onClose={() => setEnhanceOpen(false)}
        />
      )}

    </div>
  );
}

/** 集数按钮：激活时自动滚动进可视区（长剧列表） */
function EpisodeButton({ index, active, onClick }: { index: number; active: boolean; onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <button
      ref={ref}
      className={cn(
        'btn h-9 !px-1 text-xs font-medium tabular-nums rounded-xl',
        active ? 'episode-active' : 'btn-ghost'
      )}
      onClick={onClick}
    >
      {index + 1}
    </button>
  );
}

function BackButton() {
  const router = useRouter();
  return (
    <button
      className="p-2 rounded-full text-muted hover:text-content hover:bg-hover transition-colors"
      onClick={() => {
        if (window.history.length > 1) router.back();
        else router.push('/');
      }}
      aria-label="返回"
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
      </svg>
    </button>
  );
}

/** 首页按钮：直达首页，避免从外链进入时逐级 back */
function HomeButton() {
  return (
    <Link
      href="/"
      className="p-2 rounded-full text-muted hover:text-content hover:bg-hover transition-colors"
      aria-label="回首页"
      title="回首页"
    >
      <Icon name="home" className="w-4 h-4" />
    </Link>
  );
}
