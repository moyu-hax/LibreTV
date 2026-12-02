import type { DoubanItem } from './types';
import { fetchUpstream, getCache, setCache } from './fetch-utils';
import { fetchRecommendationList } from './recommendation-cdn';
import { DEFAULT_DOUBAN_PROXY, doubanDataUrls, type DoubanDataRoute } from './douban-proxy';

/** 五个周榜走用户选择的豆瓣线路；只有百度热播剧榜使用 60s API。 */

const CACHE_TTL = 60 * 60 * 1000;
const UA = 'LibreTV (+https://github.com/LibreSpark/LibreTV)';

const FALLBACK_BASE = 'https://60s.viki.moe';

function apiBase(): string {
  return (process.env['60S_API_BASE'] || 'https://60s.crystelf.top').replace(/\/+$/, '');
}

/** 榜单标识：豆瓣五个周榜 + 百度热播剧榜 */
export const HOT_LIST_IDS = [
  'douban_movie_weekly',
  'douban_tv_chinese',
  'douban_tv_global',
  'douban_show_chinese',
  'douban_show_global',
  'baidu_teleplay',
] as const;

export type HotListId = (typeof HOT_LIST_IDS)[number];

export function isHotListId(id: string): id is HotListId {
  return (HOT_LIST_IDS as readonly string[]).includes(id);
}

const COLLECTIONS: Record<Exclude<HotListId, 'baidu_teleplay'>, string> = {
  douban_movie_weekly: 'movie_weekly_best',
  douban_tv_chinese: 'tv_chinese_best_weekly',
  douban_tv_global: 'tv_global_best_weekly',
  douban_show_chinese: 'show_chinese_best_weekly',
  douban_show_global: 'show_global_best_weekly',
};

interface DoubanWeeklyRaw {
  id?: number | string;
  title?: string;
  rating?: { value: number } | null;
  cover_url?: string;
}

interface BaiduTeleplayRaw {
  title?: string;
  cover?: string | null;
}

interface SixtyResponse<T> {
  code?: number;
  data?: T;
}

/** 豆瓣周榜条目 → DoubanItem；缺标题或封面的脏数据丢弃 */
export function doubanWeeklyToItem(raw: DoubanWeeklyRaw, isTv: boolean): DoubanItem | undefined {
  if (!raw.id || !raw.title || !raw.cover_url) return undefined;
  const score = raw.rating?.value ?? 0;
  return {
    id: String(raw.id),
    title: raw.title,
    cover: raw.cover_url,
    rating: score > 0 ? String(score) : undefined,
    isTv,
  };
}

/** 百度热播剧条目 → DoubanItem；无评分，海报为空的条目丢弃 */
export function baiduTeleplayToItem(raw: BaiduTeleplayRaw, index: number): DoubanItem | undefined {
  if (!raw.title || !raw.cover) return undefined;
  return {
    // 百度榜无稳定 id，用榜单内序号保证 React key 唯一
    id: `baidu_${index}`,
    title: raw.title,
    cover: raw.cover,
    isTv: true,
  };
}

function assertArray<T>(value: unknown, what: string): T[] {
  if (!Array.isArray(value)) throw new Error(`${what}数据异常`);
  return value as T[];
}

async function fetchJson(path: string): Promise<unknown> {
  const primary = apiBase();
  // 主实例失败（限流/宕机/网络不通）时回退官方实例；两者相同则只试一次
  const bases = primary === FALLBACK_BASE ? [primary] : [primary, FALLBACK_BASE];

  let lastError: unknown;
  for (const base of bases) {
    try {
      const res = await fetchUpstream(`${base}${path}`, {
        timeoutMs: 8000,
        headers: { 'User-Agent': UA, Accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`60s API 响应异常 (${res.status})`);
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('60s API 请求失败');
}

export async function fetchHotList(id: HotListId, route: DoubanDataRoute = { proxy: DEFAULT_DOUBAN_PROXY }): Promise<DoubanItem[]> {
  const urls = id === 'baidu_teleplay' ? null : doubanDataUrls('m',
    `/rexxar/api/v2/subject_collection/${COLLECTIONS[id]}/items?start=0&count=10&items_only=1&for_mobile=1`, route);
  const cacheKey = `hot-list:${urls?.[0] ?? id}`;
  const cached = getCache<DoubanItem[]>(cacheKey);
  if (cached) return cached;

  let items: DoubanItem[];

  if (urls) {
    const raw = await fetchRecommendationList<DoubanWeeklyRaw>('subject_collection_items', urls);
    items = raw.map((entry) => doubanWeeklyToItem(entry, id !== 'douban_movie_weekly'))
      .filter((item): item is DoubanItem => item !== undefined);
  } else {
    const raw = (await fetchJson('/v2/baidu/teleplay')) as SixtyResponse<BaiduTeleplayRaw[]>;
    items = assertArray<BaiduTeleplayRaw>(raw.data, '百度热播剧榜')
      .map((entry, i) => baiduTeleplayToItem(entry, i))
      .filter((item): item is DoubanItem => item !== undefined);
  }

  if (items.length === 0) throw new Error('榜单数据为空');

  setCache(cacheKey, items, CACHE_TTL);
  return items;
}
