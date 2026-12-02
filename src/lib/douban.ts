import type { DoubanItem } from './types';
import { getCache, setCache } from './fetch-utils';
import { DEFAULT_DOUBAN_PROXY, doubanDataUrls, type DoubanDataRoute } from './douban-proxy';
import { fetchRecommendationList } from './recommendation-cdn';

interface DoubanRawSubject {
  id: string;
  title: string;
  cover: string;
  rate: string;
}

export async function fetchDoubanRecommend(type: 'movie' | 'tv', tag: string, pageStart: number, pageSize: number, route: DoubanDataRoute = { proxy: DEFAULT_DOUBAN_PROXY }): Promise<DoubanItem[]> {
  const params = new URLSearchParams({ type, tag, sort: 'recommend', page_limit: String(pageSize), page_start: String(pageStart) });
  const urls = doubanDataUrls('movie', `/j/search_subjects?${params}`, route);
  const cacheKey = `douban:${urls[0]}`;
  const cached = getCache<DoubanItem[]>(cacheKey);
  if (cached) return cached;

  const raw = await fetchRecommendationList<DoubanRawSubject>('subjects', urls);
  const items = raw.map((s) => ({
    id: s.id, title: s.title, cover: s.cover,
    rating: s.rate && s.rate !== '0' ? s.rate : undefined, isTv: type === 'tv',
  }));
  setCache(cacheKey, items, 10 * 60_000);
  return items;
}
