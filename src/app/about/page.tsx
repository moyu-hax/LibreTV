'use client';

import Link from 'next/link';
import { Header } from '@/components/header';
import { Icon } from '@/components/icon';

const SHORTCUTS = [
  { keys: ['Space'], desc: '播放 / 暂停' },
  { keys: ['←', '→'], desc: '快退 / 快进 5 秒' },
  { keys: ['↑', '↓'], desc: '调节音量（直播页切换频道）' },
  { keys: ['F'], desc: '切换全屏观影' },
  { keys: ['Alt', '←/→'], desc: '切换上一集 / 下一集' },
  { keys: ['/'], desc: '首页快速聚焦搜索框' },
];

const HIGHLIGHTS = [
  { icon: 'sparkles' as const, title: '多源聚合', desc: '同时检索多个 Apple CMS 点播源，同名影片自动合并并探测画质。' },
  { icon: 'tv' as const, title: '直播与弹幕', desc: '内置 IPTV M3U 直播与电子节目单，点播支持按集自动匹配弹幕。' },
  { icon: 'shield' as const, title: '本地优先', desc: '历史记录、观看进度与源配置均保存在本地浏览器 IndexedDB 中。' },
];

export default function AboutPage() {
  return (
    <div className="flex flex-1 flex-col">
      <Header />
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        {/* 品牌介绍卡片 */}
        <section className="card p-6 sm:p-8 relative overflow-hidden">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-80"
            style={{
              background:
                'radial-gradient(60% 80% at 90% 0%, rgb(var(--c-accent) / 0.12), transparent 65%)',
            }}
          />
          <div className="relative flex flex-col sm:flex-row sm:items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icons/icon-512.png"
              alt="LibreTV"
              className="w-14 h-14 rounded-2xl shadow-md ring-1 ring-black/10 dark:ring-white/15 shrink-0"
            />
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-extrabold tracking-tight brand-gradient">关于 LibreTV</h1>
                <span className="tag bg-accent/15 text-accent">免费 · 无广告 · 开源</span>
              </div>
              <p className="text-sm text-muted leading-relaxed">
                LibreTV 是一个免费的在线视频搜索与观看平台。输入片名即可在多个点播源中聚合搜索，
                无需注册、无内嵌广告、不存储任何视频文件。所有播放内容均来自第三方公开接口。
              </p>
            </div>
          </div>

          <div className="relative grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6 pt-6 border-t border-line/70">
            {HIGHLIGHTS.map((item) => (
              <div key={item.title} className="rounded-xl bg-chip/55 border border-line/60 p-3.5 space-y-1.5">
                <div className="flex items-center gap-2 text-content font-semibold text-sm">
                  <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-accent/15 text-accent">
                    <Icon name={item.icon} className="w-4 h-4" />
                  </span>
                  {item.title}
                </div>
                <p className="text-xs text-muted leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 快捷键卡片 */}
        <section className="card p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <span className="flex items-center justify-center w-8 h-8 rounded-xl bg-accent/15 text-accent">
              <Icon name="keyboard" className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-content">快捷操作</h2>
              <p className="text-xs text-faint">桌面键盘快捷键与移动端手势</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SHORTCUTS.map((s) => (
              <div
                key={s.desc}
                className="flex items-center justify-between gap-3 rounded-xl bg-chip/55 border border-line/60 px-3.5 py-2.5"
              >
                <span className="text-xs sm:text-sm text-muted">{s.desc}</span>
                <span className="flex items-center gap-1 shrink-0">
                  {s.keys.map((k) => (
                    <kbd key={k} className="kbd">{k}</kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-faint">
            提示：移动端观看视频时长按画面可开启 3 倍速播放。
          </p>
        </section>

        {/* 隐私与数据 + 免责声明 */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <section className="card p-6 md:col-span-2 space-y-3">
            <div className="flex items-center gap-2.5 mb-1">
              <span className="flex items-center justify-center w-8 h-8 rounded-xl bg-success/15 text-success">
                <Icon name="shield" className="w-4 h-4" />
              </span>
              <h2 className="text-base font-semibold text-content">隐私与数据说明</h2>
            </div>
            <p className="text-sm text-muted leading-relaxed">
              你的搜索历史、观看进度等数据仅保存在本设备浏览器中（IndexedDB），不会上传到服务器。
              聚合搜索请求由服务端代理转发，第三方数据源不会看到你的 IP 地址。
            </p>
            <p className="text-sm text-muted leading-relaxed">
              点播弹幕默认开启。本站服务端会按片名查询第三方弹幕服务并获取所选剧集的弹幕，不提供你的 IP 或视频播放地址。
              自定义弹幕 Token 仅保存在本机，请求时由本站转交给你指定的服务；不随设置导出。
            </p>
            <p className="text-sm text-muted leading-relaxed">
              豆瓣推荐和周榜由本站通过你选择的数据线路获取。数据与海报默认使用 CMLiussss 腾讯云，可在「豆瓣代理」分别更改。
              浏览器加载海报时，所选图床能看到你的 IP；选「服务器代理」时，豆瓣只会收到本站服务器的请求。Bangumi 放送表继续使用内置 CDN。
            </p>
            {process.env.NEXT_PUBLIC_BUSUANZI_ENABLED !== 'false' && (
              <p className="text-sm text-muted leading-relaxed">
                访问统计由 busz.zone.id 提供。统计服务会收到你的 IP、本站域名和页面路径，并使用本机保存的访客标识去重；不发送搜索词或播放地址。
              </p>
            )}
          </section>

          <section className="card p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5">
                <span className="flex items-center justify-center w-8 h-8 rounded-xl bg-warning/15 text-warning">
                  <Icon name="alert" className="w-4 h-4" />
                </span>
                <h2 className="text-base font-semibold text-content">免责声明</h2>
              </div>
              <p className="text-sm text-muted leading-relaxed">
                本项目不存储、不制作任何视频内容，仅提供第三方公开接口的聚合与播放能力。
                请尊重版权，所有内容的合法性由对应数据源负责。
              </p>
            </div>
            <Link href="/" className="btn-ghost w-full">
              <Icon name="home" className="w-4 h-4" />
              返回首页发现
            </Link>
          </section>
        </div>
      </main>
    </div>
  );
}
