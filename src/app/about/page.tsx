'use client';

import { Header } from '@/components/header';

export default function AboutPage() {
  return (
    <div className="flex flex-1 flex-col">
      <Header />
      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-10 space-y-8">
        <section>
          <h1 className="text-xl font-bold text-content mb-3">关于 LibreTV</h1>
          <p className="text-sm text-muted leading-relaxed">
            LibreTV 是一个免费的在线视频搜索与观看平台。输入片名即可在多个点播源中聚合搜索，
            无需注册、无内嵌广告、不存储任何视频文件。所有播放内容均来自第三方公开接口。
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-content mb-2.5">快捷键</h2>
          <ul className="text-sm text-muted space-y-1.5 list-disc list-inside">
            <li><code className="text-accent">空格</code> 播放 / 暂停</li>
            <li><code className="text-accent">←</code> / <code className="text-accent">→</code> 快退 / 快进 5 秒</li>
            <li><code className="text-accent">↑</code> / <code className="text-accent">↓</code> 音量调节</li>
            <li><code className="text-accent">F</code> 切换全屏</li>
            <li><code className="text-accent">Alt + ←/→</code> 上一集 / 下一集</li>
            <li>移动端长按视频可 3 倍速播放</li>
          </ul>
        </section>

        <section>
          <h2 className="text-base font-semibold text-content mb-2.5">隐私与数据</h2>
          <p className="text-sm text-muted leading-relaxed">
            你的搜索历史、观看进度等数据仅保存在本设备浏览器中（IndexedDB），不会上传到服务器。
            聚合搜索请求由服务端代理转发，第三方数据源不会看到你的 IP 地址。
          </p>
          <p className="mt-2 text-sm text-muted leading-relaxed">
            点播弹幕默认关闭。开启后，本站服务端会按片名查询第三方弹幕服务并获取所选剧集的弹幕，不提供你的 IP 或视频播放地址。
            自定义弹幕 Token 仅保存在本机，请求时由本站转交给你指定的服务；不随设置导出。
          </p>
          <p className="mt-2 text-sm text-muted leading-relaxed">
            豆瓣推荐和周榜由本站通过你选择的数据线路获取。数据与海报默认使用 CMLiussss 腾讯云，可在「豆瓣代理」分别更改。
            浏览器加载海报时，所选图床能看到你的 IP；选「服务器代理」时，豆瓣只会收到本站服务器的请求。Bangumi 放送表继续使用内置 CDN。
          </p>
          {process.env.NEXT_PUBLIC_BUSUANZI_ENABLED !== 'false' && (
            <p className="mt-2 text-sm text-muted leading-relaxed">
              访问统计由 busz.zone.id 提供。统计服务会收到你的 IP、本站域名和页面路径，并使用本机保存的访客标识去重；不发送搜索词或播放地址。
            </p>
          )}
        </section>

        <section>
          <h2 className="text-base font-semibold text-content mb-2.5">免责声明</h2>
          <p className="text-sm text-faint leading-relaxed">
            本项目不存储、不制作任何视频内容，仅提供第三方公开接口的聚合与播放能力。
            请尊重版权，所有内容的合法性由对应数据源负责。
          </p>
        </section>
      </main>
    </div>
  );
}
