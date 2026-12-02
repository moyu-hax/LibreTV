'use client';

import { useState } from 'react';
import { customProxyPrefix, DOUBAN_DATA_PROXIES, DOUBAN_IMAGE_PROXIES, type ProxyPreference } from '@/lib/douban-proxy';
import { useAppStore } from '@/lib/store';
import { Dropdown, type DropdownOption } from './dropdown';
import { SectionTitle } from './settings-shared';
import { useToast } from './toast';

export function DoubanProxyPanel() {
  const data = useAppStore((s) => s.doubanDataProxy);
  const image = useAppStore((s) => s.doubanImageProxy);
  const update = useAppStore((s) => s.updateSettings);
  return (
    <section>
      <SectionTitle title="豆瓣代理" hint="腾讯云和阿里云互为备用，优先使用你选的线路。" />
      <div className="divide-y divide-line">
        <ProxySelect label="豆瓣数据代理" options={DOUBAN_DATA_PROXIES} value={data} onChange={(doubanDataProxy) => update({ doubanDataProxy })} />
        <ProxySelect label="豆瓣图片代理" options={DOUBAN_IMAGE_PROXIES} value={image} onChange={(doubanImageProxy) => update({ doubanImageProxy })} />
      </div>
    </section>
  );
}

function ProxySelect<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly DropdownOption<T>[]; value: ProxyPreference<T>; onChange: (v: ProxyPreference<T>) => void;
}) {
  const { toast } = useToast();
  const [pending, setPending] = useState<T | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const mode = pending ?? value.mode;
  const credit = mode.startsWith('cmliu-') ? ['CMLiussss', 'cmliu'] : mode === 'zwei' ? ['Zwei', 'bestzwei'] : null;

  return (
    <div className="space-y-2 py-4 first:pt-1">
      <h3 className="text-sm font-medium text-content">{label}</h3>
      <Dropdown ariaLabel={label} className="[&>button]:w-full [&>ul]:w-full" value={mode} options={options} onChange={(next) => {
        setDraft(null);
        setInvalid(false);
        // 首次填写时继续沿用原线路，避免把半个地址发给服务端。
        if (next === 'custom' && !value.customUrl) { setPending(next); return; }
        setPending(null);
        onChange({ ...value, mode: next });
      }} />
      {mode === 'custom' && (
        <form className="space-y-1.5" onSubmit={(e) => {
          e.preventDefault();
          const customUrl = customProxyPrefix(draft ?? value.customUrl);
          if (!customUrl) { setInvalid(true); return; }
          setPending(null);
          setDraft(null);
          setInvalid(false);
          onChange({ mode, customUrl });
          toast(`已保存${label}`, 'success');
        }}>
          <div className="flex gap-2">
            <input aria-label={`${label}地址`} aria-invalid={invalid} className="input min-w-0 flex-1" inputMode="url" autoComplete="off" spellCheck={false}
              placeholder="https://proxy.example.com/?url=" value={draft ?? value.customUrl}
              onChange={(e) => { setDraft(e.target.value); setInvalid(false); }} />
            <button type="submit" className="btn-primary shrink-0">保存</button>
          </div>
          {invalid && <p role="alert" className="text-xs text-danger">请输入 HTTPS 代理前缀，不含账号、密码或片段。</p>}
        </form>
      )}
      {credit && <div className="text-center text-xs text-faint"><a className="hover:text-accent hover:underline" href={`https://github.com/${credit[1]}`} target="_blank" rel="noopener noreferrer">Thanks to @{credit[0]}</a></div>}
    </div>
  );
}
