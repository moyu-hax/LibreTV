'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/components/auth';
import { recordPageView, type VisitCounts } from '@/lib/busuanzi';

/** 上游仓库最新 tag（即最新版本号），用于页脚的更新检测 */
const UPSTREAM_TAGS_API = 'https://api.github.com/repos/LibreSpark/LibreTV/tags?per_page=1';

/** 页脚版本号的更新检测结果；null 表示无需检测（本地 dev 构建） */
type UpstreamUpdate = { status: 'checking' | 'latest' | 'newer'; latest?: string };

/** 点分版本号比较：a 大于 b 返回正数 */
function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** 检测上游是否有更新的版本；检测失败或本地构建（dev）时静默返回 null */
function useUpstreamUpdate(current: string | null): UpstreamUpdate | null {
  const [state, setState] = useState<UpstreamUpdate | null>({ status: 'checking' });
  useEffect(() => {
    if (!current || current === 'dev') {
      setState(null);
      return;
    }
    // 按当前版本隔离缓存到 sessionStorage：一次会话最多请求一次 GitHub API
    const cacheKey = `upstream-latest-tag:${current}`;
    const cached = sessionStorage.getItem(cacheKey);
    if (cached) {
      setState(
        compareVersions(cached, current) > 0
          ? { status: 'newer', latest: cached }
          : { status: 'latest' },
      );
      return;
    }
    let alive = true;
    fetch(UPSTREAM_TAGS_API)
      .then((r) => (r.ok ? r.json() : []))
      .then((tags: { name?: string }[]) => {
        const name = tags[0]?.name?.replace(/^v/, '');
        if (!name || !alive) return;
        try {
          sessionStorage.setItem(cacheKey, name);
        } catch {
          /* 隐私模式等场景下缓存不可写，忽略即可 */
        }
        setState(
          compareVersions(name, current) > 0
            ? { status: 'newer', latest: name }
            : { status: 'latest' },
        );
      })
      .catch(() => {
        /* 网络受限 / 触发 GitHub 限流时静默跳过 */
        if (alive) setState(null);
      });
    return () => {
      alive = false;
    };
  }, [current]);
  return state;
}

/** 页脚仓库链接上的悬停提示：显示更新检测结果 */
function UpdateTip({ update }: { update: UpstreamUpdate | null }) {
  const tip =
    update === null
      ? null
      : update.status === 'newer'
        ? `发现新版本 v${update.latest}`
        : update.status === 'latest'
          ? '已是最新版本'
          : '正在检测更新…';
  if (!tip) return null;
  return (
    <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-line bg-chip px-2 py-1 text-faint shadow-sm group-hover:block">
      {tip}
    </span>
  );
}

function VisitCounter() {
  const [counts, setCounts] = useState<VisitCounts | null>(null);
  const reported = useRef(false);
  useEffect(() => {
    // 组件按 pathname 挂载；Strict Mode 重放 effect 不应多记一次访问。
    if (reported.current) return;
    reported.current = true;
    recordPageView().then(setCounts).catch(() => { /* 统计不可用时保留占位 */ });
  }, []);

  return (
    <p className="inline-flex items-center gap-2 justify-self-center md:justify-self-end whitespace-nowrap rounded-full border border-line/70 bg-chip/50 px-3 py-1 text-[11px] text-muted tabular-nums">
      <span>
        访问 <span id="busuanzi_site_pv" className="font-semibold text-accent">{counts?.site_pv ?? '—'}</span>
      </span>
      <span aria-hidden="true" className="text-line">·</span>
      <span>
        访客 <span id="busuanzi_site_uv" className="font-semibold text-accent">{counts?.site_uv ?? '—'}</span>
      </span>
    </p>
  );
}

export function SiteFooter() {
  const pathname = usePathname();
  const { version } = useAuth();
  const upstreamUpdate = useUpstreamUpdate(version);
  return (
    <footer className="mt-auto border-t border-line/60 bg-surface/40 backdrop-blur-sm">
      <div className="max-w-7xl mx-auto grid items-center gap-2.5 px-4 py-4 sm:px-6 md:grid-cols-[1fr_auto_1fr]">
        <p className="justify-self-center text-xs text-faint md:col-start-2 flex items-center gap-1.5">
          <a
            href="https://github.com/LibreSpark/LibreTV"
            target="_blank"
            rel="noopener noreferrer"
            className="group relative inline-flex items-center gap-1.5 cursor-help font-medium text-muted hover:text-accent transition-colors"
          >
            LibreTV
            {version && (
              <span className="rounded-full bg-chip border border-line/70 px-1.5 py-0.5 text-[10px] font-mono text-faint group-hover:border-accent/40 group-hover:text-accent transition-colors">
                v{version}
              </span>
            )}
            {version && <UpdateTip update={upstreamUpdate} />}
          </a>
          <span aria-hidden className="text-line">·</span>
          <span>AGPL-3.0</span>
        </p>
        {process.env.NEXT_PUBLIC_BUSUANZI_ENABLED !== 'false' && <VisitCounter key={pathname} />}
      </div>
    </footer>
  );
}
