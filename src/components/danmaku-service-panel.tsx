'use client';

import { DEFAULT_DANMAKU_TIMEOUT, DEFAULT_DANMAKU_URL, parsePersonalDanmakuConfig } from '@/lib/danmaku-config';
import { saveDanmakuProfile, useDanmakuProfile } from '@/lib/danmaku-profile';
import { Icon } from './icon';
import { SectionTitle } from './settings-shared';
import { useToast } from './toast';

export function DanmakuServicePanel() {
  const { config, revision } = useDanmakuProfile();
  const { toast } = useToast();

  function save(form: FormData | null) {
    try {
      saveDanmakuProfile(form ? parsePersonalDanmakuConfig({
        baseUrl: form.get('baseUrl'), token: form.get('token'), timeoutSeconds: Number(form.get('timeoutSeconds')),
      }) : null);
      toast(form ? '已保存个人弹幕服务' : '已恢复站点默认弹幕服务', 'success');
    } catch (err) {
      toast(err instanceof DOMException ? '浏览器未允许保存设置' : err instanceof Error ? err.message : '保存失败', 'error');
    }
  }

  return (
    <section>
      <SectionTitle title="弹幕服务" hint={config ? '当前使用：个人配置' : '当前使用：站点默认'} />
      <form key={revision} className="space-y-3" onSubmit={(event) => { event.preventDefault(); save(new FormData(event.currentTarget)); }}>
        <label className="block space-y-1 text-sm text-content">
          <span>API 根地址</span>
          <input name="baseUrl" className="input w-full" type="url" required autoComplete="off" spellCheck={false}
            defaultValue={config?.baseUrl ?? DEFAULT_DANMAKU_URL} aria-describedby="danmaku-url-hint" />
          <span id="danmaku-url-hint" className="block text-xs text-faint">HTTPS 地址，不含 Token 和 /api/v2。</span>
        </label>
        <label className="block space-y-1 text-sm text-content">
          <span>个人 API Token</span>
          <input name="token" className="input w-full" type="password" required autoComplete="new-password" spellCheck={false}
            defaultValue={config?.token ?? ''} aria-describedby="danmaku-token-hint" />
          <span id="danmaku-token-hint" className="block text-xs text-faint">保存在此浏览器，不随配置导出。请求时由本站转交给你指定的服务。</span>
        </label>
        <label className="block space-y-1 text-sm text-content">
          <span>请求超时（秒）</span>
          <input name="timeoutSeconds" className="input block w-24" type="number" required min={1} max={60} step={1}
            defaultValue={config?.timeoutSeconds ?? DEFAULT_DANMAKU_TIMEOUT} />
        </label>
        <div className="flex flex-wrap gap-2 pt-1">
          <button className="btn-primary btn-sm" type="submit"><Icon name="check" className="size-4" />保存个人配置</button>
          <button className="btn-ghost btn-sm" type="button" disabled={!config} onClick={() => save(null)}>
            <Icon name="undo" className="size-4" />恢复站点默认
          </button>
        </div>
      </form>
    </section>
  );
}
