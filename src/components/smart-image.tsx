'use client';

import { useEffect, useState } from 'react';
import { buildImageCandidates } from '@/lib/utils';

interface SmartImageProps {
  /** 原始图片地址（未经代理加工，降级链由本组件按加载方式生成） */
  url?: string;
  mode: 'direct' | 'proxy' | 'custom';
  customProxy?: string;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
  /** 候选链耗尽后回调，调用方切换占位图等兜底 UI */
  onExhausted?: () => void;
}

export function SmartImage({ url, mode, customProxy = '', ...props }: SmartImageProps) {
  const candidates = buildImageCandidates(url, mode, customProxy);
  return <CandidateImage key={JSON.stringify(candidates)} candidates={candidates} {...props} />;
}

/** 调用方按候选地址设 key；换线后从新线路的第一张图重试，包括之前已失败的海报。 */
export function CandidateImage({ candidates, alt, className, loading = 'lazy', onExhausted }:
  Pick<SmartImageProps, 'alt' | 'className' | 'loading' | 'onExhausted'> & { candidates: string[] }) {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (idx >= candidates.length) onExhausted?.();
  }, [idx, candidates.length, onExhausted]);

  const src = candidates[idx];
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className={className}
      loading={loading}
      referrerPolicy="no-referrer"
      onError={() => setIdx((i) => i + 1)}
    />
  );
}
