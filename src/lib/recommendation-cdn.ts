import { fetchUpstreamJson } from './fetch-utils';

/** 豆瓣列表在字段里，Bangumi 日历是顶层数组。只有可翻页的分类允许空结果。 */
export async function fetchRecommendationList<T>(feed: 'subjects' | 'subject_collection_items' | 'calendar', urls: string[]): Promise<T[]> {
  for (const url of urls) {
    try {
      const data = await fetchUpstreamJson<unknown>(url, {
        headers: {
          Accept: 'application/json', 'User-Agent': 'LibreTV (+https://github.com/LibreSpark/LibreTV)',
          ...(feed === 'calendar' ? {} : { Referer: 'https://movie.douban.com/' }),
        },
        safeRedirects: false, redirect: 'error',
      });
      const list = feed === 'calendar' ? data : (data as Record<string, unknown> | null)?.[feed];
      if (Array.isArray(list) && (feed === 'subjects' || list.length)) return list;
    } catch {
      // 只有有备用地址的 CDN 线路才重试；不隐式回到原站。
    }
  }
  throw new Error(`${feed === 'calendar' ? 'Bangumi CDN' : '所选豆瓣数据线路'} 暂时不可用`);
}
