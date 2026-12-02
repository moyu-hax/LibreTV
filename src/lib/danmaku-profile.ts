'use client';

import { create } from 'zustand';
import { parsePersonalDanmakuConfig, type DanmakuServiceConfig } from './danmaku-config';

// 独立于可导出的 libretv-settings。查询和手动匹配只用 revision 区分服务，不使用 Token。
const STORAGE_KEY = 'libretv-danmaku-service';
export const useDanmakuProfile = create<{ config: DanmakuServiceConfig | null; revision: number }>(() => ({ config: null, revision: 0 }));

function apply(config: DanmakuServiceConfig | null) {
  useDanmakuProfile.setState((state) => ({ config, revision: state.revision + 1 }));
}

export function saveDanmakuProfile(config: DanmakuServiceConfig | null) {
  if (config) localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  else localStorage.removeItem(STORAGE_KEY);
  apply(config);
}

export function syncDanmakuProfile() {
  const read = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      apply(raw ? parsePersonalDanmakuConfig(JSON.parse(raw)) : null);
    } catch {
      apply(null);
    }
  };
  read();
  const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY || event.key === null) read(); };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
