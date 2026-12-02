import type { DanmakuComment, DanmakuEpisode, DanmakuWork } from './types';
import { runWithSSRFProtection } from './ssrf';

/** 自动和手动匹配共用同一组上游接口，只把播放器需要的字段返回给浏览器。 */
export function danmakuService(base: string, token: string, signal: AbortSignal) {
  async function get<T>(path: string) {
    const res = await runWithSSRFProtection({}, () => fetch(`${base}/${encodeURIComponent(token)}/api/v2/${path}`, {
      signal, headers: { Accept: 'application/json' }, cache: 'no-store', redirect: 'error',
    }));
    if (!res.ok) throw new Error('upstream');
    const data: T & { success?: boolean; errorCode?: number } = await res.json();
    if (data.success === false || data.errorCode) throw new Error('upstream');
    return data;
  }

  return {
    async search(keyword: string): Promise<DanmakuWork[]> {
      const { animes } = await get<{ animes: { animeId: number; animeTitle: string; startDate?: string; episodeCount?: number }[] }>(
        `search/anime?${new URLSearchParams({ keyword })}`,
      );
      return animes.flatMap((a) => {
        const id = Number(a?.animeId);
        if (!Number.isSafeInteger(id) || id < 1 || !a?.animeTitle?.trim()) return [];
        return [{ id, title: a.animeTitle, year: a.startDate?.slice(0, 4) || a.animeTitle.match(/[(（](\d{4})[)）]/)?.[1], count: a.episodeCount }];
      });
    },

    async episodes(workId: number): Promise<DanmakuEpisode[]> {
      const { bangumi } = await get<{ bangumi: { episodes: { episodeId: number; episodeTitle?: string; episodeNumber?: string | number }[] } }>(`bangumi/${workId}`);
      return bangumi.episodes.flatMap((ep, i) => {
        const id = Number(ep?.episodeId);
        if (!Number.isSafeInteger(id) || id < 1) return [];
        const n = Number(ep.episodeNumber);
        return [{ id, title: ep.episodeTitle || `第 ${i + 1} 集`, number: Number.isFinite(n) && n > 0 ? n : null }];
      });
    },

    async comments(episodeId: number): Promise<DanmakuComment[]> {
      const { comments } = await get<{ comments: { p: string; m: string }[] }>(`comment/${episodeId}?format=json`);
      if (!Array.isArray(comments)) throw new Error('invalid comments');
      // 跨全片等距取样，再限制每秒密度，避免长片只留下片头。
      const stride = Math.max(1, Math.ceil(comments.length / 4000));
      const density = new Map<number, number>();
      const result: DanmakuComment[] = [];
      for (let i = 0; i < comments.length; i += stride) {
        const item = comments[i];
        if (typeof item?.p !== 'string' || typeof item.m !== 'string') continue;
        const [timestamp, mode, rgb] = item.p.split(',', 3);
        const time = Number(timestamp);
        const text = item.m.trim();
        if (!text || !timestamp.trim() || !Number.isFinite(time) || time < 0) continue;
        const second = Math.floor(time);
        const count = density.get(second) ?? 0;
        if (count >= 3) continue;
        density.set(second, count + 1);
        const color = Number(rgb);
        result.push({ text, time, mode: mode === '5' ? 1 : mode === '4' ? 2 : 0,
          color: rgb && Number.isInteger(color) && color >= 0 && color <= 0xffffff ? `#${color.toString(16).padStart(6, '0')}` : '#ffffff' });
      }
      return result;
    },
  };
}
