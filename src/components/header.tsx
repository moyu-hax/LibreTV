'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ThemeToggle } from './theme';
import { SourceManagerDrawer, type SettingsTargetTab } from './source-manager';
import { HistoryPanel } from './history-panel';
import { requestShowDownloadManager } from './download-manager';
import { Icon, type IconName } from './icon';
import { SearchHistoryDropdown, useSearchHistory } from './search-history';
import { cn } from '@/lib/utils';

const OPEN_SETTINGS_EVENT = 'libretv:open-settings';

/** 供页面内引导按钮（如首页/直播页空态）直接唤起设置抽屉并切到目标面板 */
export function requestOpenSettings(tab?: SettingsTargetTab) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: tab }));
}

/** 顶部导航：品牌标识、胶囊导航、搜索框（首页外）、历史、下载、设置 */
export function Header({ showSearch = false }: { showSearch?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTarget, setSettingsTarget] = useState<{ tab: SettingsTargetTab; seq: number } | undefined>(undefined);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** 移动端（<sm）折叠菜单 */
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchHistory = useSearchHistory(query);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const tab = (e as CustomEvent<SettingsTargetTab | undefined>).detail;
      if (tab) setSettingsTarget((prev) => ({ tab, seq: (prev?.seq ?? 0) + 1 }));
      setMenuOpen(false);
      setSettingsOpen(true);
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
  }, []);

  const closeMenu = () => setMenuOpen(false);

  const submitSearch = (text: string) => {
    const q = text.trim().slice(0, 100);
    if (!q) return;
    searchHistory.close();
    closeMenu();
    router.push(`/?s=${encodeURIComponent(q)}`, { scroll: false });
    searchHistory.record(q);
  };

  const pickHistory = (text: string) => {
    setQuery(text);
    submitSearch(text);
  };

  return (
    <>
      <header className="sticky top-0 z-40 glass-bar">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[3.75rem] flex items-center gap-3">
          <Link
            href="/"
            aria-label="LibreTV 首页"
            className="group flex items-center gap-2.5 shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/45"
          >
            <span className="relative flex items-center justify-center rounded-xl p-0.5 transition-transform duration-200 group-hover:scale-105">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icons/icon-512.png"
                alt=""
                className="w-8 h-8 rounded-[10px] shadow-sm ring-1 ring-black/10 dark:ring-white/15"
              />
            </span>
            <span className="text-base font-bold tracking-tight brand-gradient">LibreTV</span>
          </Link>

          {/* 桌面主导航胶囊（首页 / 直播 / 关于） */}
          <nav aria-label="主导航" className="hidden md:flex items-center gap-0.5 rounded-full bg-chip/75 border border-line/70 p-1 ml-2">
            <HeaderLink href="/" active={pathname === '/'}>
              发现
            </HeaderLink>
            <HeaderLink href="/live" active={pathname === '/live'}>
              <span className="inline-flex items-center gap-1.5">
                直播
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" aria-hidden />
              </span>
            </HeaderLink>
            <HeaderLink href="/about" active={pathname === '/about'}>
              关于
            </HeaderLink>
          </nav>

          {showSearch && (
            <form
              className="flex-1 max-w-md hidden sm:block ml-1"
              onSubmit={(e) => {
                e.preventDefault();
                submitSearch(query);
              }}
            >
              <div ref={searchHistory.containerRef} className="relative">
                <Icon
                  name="search"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-faint"
                />
                <input
                  className={cn(
                    'input w-full h-9 !pl-9 !pr-3 !rounded-full bg-chip/80',
                    searchHistory.visible &&
                      '!rounded-t-2xl !rounded-b-none border-accent border-b-line bg-surface-raised focus-visible:ring-0'
                  )}
                  aria-label="搜索影片"
                  placeholder="搜索影片..."
                  value={query}
                  maxLength={100}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    searchHistory.resetActive();
                  }}
                  onFocus={searchHistory.onFocus}
                  onKeyDown={(e) => searchHistory.onKeyDown(e, pickHistory)}
                  role="combobox"
                  aria-expanded={searchHistory.visible}
                  aria-controls="header-search-history"
                  aria-autocomplete="list"
                  aria-activedescendant={
                    searchHistory.visible && searchHistory.activeIndex >= 0
                      ? `header-search-history-${searchHistory.activeIndex}`
                      : undefined
                  }
                />
                {searchHistory.visible && (
                  <SearchHistoryDropdown
                    id="header-search-history"
                    matches={searchHistory.matches}
                    activeIndex={searchHistory.activeIndex}
                    onPick={pickHistory}
                    onRemove={searchHistory.remove}
                    onClearAll={searchHistory.clearAll}
                  />
                )}
              </div>
            </form>
          )}

          <div className="flex-1 sm:hidden" />

          {/* 桌面 / 平板：辅助链接（sm~md）与工具栏 */}
          <div className="hidden sm:flex items-center gap-1 ml-auto">
            <div className="flex md:hidden items-center gap-0.5 mr-1">
              <HeaderLink href="/live" active={pathname === '/live'}>
                直播
              </HeaderLink>
              <HeaderLink href="/about" active={pathname === '/about'}>
                关于
              </HeaderLink>
            </div>
            <div className="flex items-center gap-0.5 rounded-full bg-chip/60 border border-line/60 p-0.5">
              <ThemeToggle />
              <IconButton label="观看历史" onClick={() => setHistoryOpen(true)}>
                <Icon name="clock" className="w-[18px] h-[18px]" />
              </IconButton>
              <IconButton label="下载管理" onClick={requestShowDownloadManager}>
                <Icon name="download" className="w-[18px] h-[18px]" />
              </IconButton>
              <IconButton label="设置" onClick={() => setSettingsOpen(true)}>
                <Icon name="gear" className="w-[18px] h-[18px]" />
              </IconButton>
            </div>
          </div>

          {/* 手机：设置直接露出，其余收进折叠菜单 */}
          <div className="sm:hidden flex items-center gap-1 shrink-0">
            <IconButton
              label="设置"
              onClick={() => {
                closeMenu();
                setSettingsOpen(true);
              }}
            >
              <Icon name="gear" className="w-5 h-5" />
            </IconButton>
            <IconButton
              label={menuOpen ? '关闭菜单' : '打开菜单'}
              expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <Icon name={menuOpen ? 'close' : 'menu'} className="w-5 h-5" />
            </IconButton>
          </div>
        </div>

        {/* 手机折叠菜单 */}
        {menuOpen && (
          <nav
            aria-label="主菜单"
            className="sm:hidden border-t border-line/70 bg-surface/95 backdrop-blur-xl px-4 py-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom))] animate-fade-in shadow-xl"
          >
            <div className="grid grid-cols-2 gap-2">
              <MenuRow href="/" active={pathname === '/'} icon="sparkles" onNavigate={closeMenu}>
                发现影视
              </MenuRow>
              <MenuRow href="/live" active={pathname === '/live'} icon="tv" onNavigate={closeMenu}>
                电视直播
              </MenuRow>
              <MenuAction
                icon="clock"
                onClick={() => {
                  closeMenu();
                  setHistoryOpen(true);
                }}
              >
                观看历史
              </MenuAction>
              <MenuAction
                icon="download"
                onClick={() => {
                  closeMenu();
                  requestShowDownloadManager();
                }}
              >
                下载管理
              </MenuAction>
              <MenuRow href="/about" active={pathname === '/about'} icon="shield" onNavigate={closeMenu}>
                关于与隐私
              </MenuRow>
              <div className="flex items-center justify-between rounded-xl border border-line/70 bg-chip/70 px-3 py-2">
                <span className="text-xs font-medium text-muted">外观</span>
                <ThemeToggle />
              </div>
            </div>
          </nav>
        )}
      </header>

      <SourceManagerDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        targetTab={settingsTarget}
      />
      <HistoryPanel open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </>
  );
}

function HeaderLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={cn(
        'px-3.5 py-1 rounded-full text-xs font-medium transition-all duration-150',
        active
          ? 'bg-surface-raised text-content shadow-sm ring-1 ring-line/80'
          : 'text-muted hover:text-content hover:bg-hover/60'
      )}
    >
      {children}
    </Link>
  );
}

function IconButton({
  label,
  onClick,
  expanded,
  children,
}: {
  label: string;
  onClick: () => void;
  expanded?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      className="p-2 rounded-full text-muted hover:text-content hover:bg-hover/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/45"
      title={label}
      aria-label={label}
      aria-expanded={expanded}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function MenuRow({
  href,
  active,
  icon,
  onNavigate,
  children,
}: {
  href: string;
  active: boolean;
  icon: IconName;
  onNavigate: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className={cn(
        'flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors',
        active
          ? 'border-accent/40 bg-accent/10 text-accent'
          : 'border-line/70 bg-chip/50 text-muted hover:bg-hover hover:text-content'
      )}
    >
      <Icon name={icon} className="w-4 h-4 shrink-0" />
      {children}
    </Link>
  );
}

function MenuAction({
  icon,
  onClick,
  children,
}: {
  icon: IconName;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2.5 rounded-xl border border-line/70 bg-chip/50 px-3 py-2.5 text-sm font-medium text-muted hover:bg-hover hover:text-content transition-colors text-left"
    >
      <Icon name={icon} className="w-4 h-4 shrink-0" />
      {children}
    </button>
  );
}
