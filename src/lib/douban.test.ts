import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchDoubanRecommend } from './douban';
import { fetchHotList } from './douban-weekly';
import { fetchBangumiCalendar } from './bangumi';
import { fetchUpstream, fetchUpstreamJson } from './fetch-utils';
import type { DoubanDataRoute } from './douban-proxy';

vi.mock('./fetch-utils', async (original) => ({
  ...await original<typeof import('./fetch-utils')>(), fetchUpstreamJson: vi.fn(), fetchUpstream: vi.fn(),
}));
const list = vi.mocked(fetchUpstreamJson);
afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });

describe('内置豆瓣 CDN', () => {
  it('保留自定义标签和分页，主线路异常时从备用线路读取并缓存结果', async () => {
    list.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce({
      subjects: [{ id: '7', title: '剧', cover: 'https://img3.doubanio.com/poster.jpg', rate: '8.1' }],
    });
    const load = () => fetchDoubanRecommend('tv', '日剧 & 新剧', 25, 25);
    const items = await load();
    expect(items).toEqual([{ id: '7', title: '剧', cover: 'https://img3.doubanio.com/poster.jpg', rating: '8.1', isTv: true }]);
    expect(await load()).toEqual(items);
    const urls = list.mock.calls.map(([url]) => new URL(url));
    expect(urls.map((u) => u.host)).toEqual(['movie.douban.cmliussss.net', 'movie.douban.cmliussss.com']);
    expect(urls[0].pathname).toBe('/j/search_subjects');
    expect(urls[0].search).toBe(urls[1].search);
    expect(Object.fromEntries(urls[0].searchParams)).toEqual({ type: 'tv', tag: '日剧 & 新剧', sort: 'recommend', page_start: '25', page_limit: '25' });
  });

  it('空分页不重试，错误结构则换线；双线路失败不访问原站', async () => {
    list.mockResolvedValueOnce({ subjects: [] });
    expect(await fetchDoubanRecommend('movie', '热门', 1000, 24)).toEqual([]);
    expect(list).toHaveBeenCalledTimes(1);
    list.mockResolvedValueOnce({ error: 'rate limited' }).mockRejectedValueOnce(new Error());
    await expect(fetchDoubanRecommend('movie', '热门', 0, 24)).rejects.toThrow('豆瓣数据线路');
    expect(list.mock.calls.map(([url]) => new URL(url).hostname)).toEqual([
      'movie.douban.cmliussss.net', 'movie.douban.cmliussss.net', 'movie.douban.cmliussss.com',
    ]);
  });

  it.each([
    ['douban_movie_weekly', 'movie_weekly_best'], ['douban_tv_chinese', 'tv_chinese_best_weekly'],
    ['douban_tv_global', 'tv_global_best_weekly'], ['douban_show_chinese', 'show_chinese_best_weekly'],
    ['douban_show_global', 'show_global_best_weekly'],
  ] as const)('%s 从移动端 CDN 获取对应周榜', async (id, collection) => {
    list.mockResolvedValueOnce({ subject_collection_items: [] }).mockResolvedValueOnce({
      subject_collection_items: [{ id: '77', title: '榜单条目', cover_url: 'https://img9.doubanio.com/a.jpg', rating: { value: 9 } }],
    });
    expect(await fetchHotList(id)).toEqual([{ id: '77', title: '榜单条目', cover: 'https://img9.doubanio.com/a.jpg', rating: '9', isTv: id !== 'douban_movie_weekly' }]);
    expect(list.mock.calls.map(([url]) => new URL(url).host)).toEqual(['m.douban.cmliussss.net', 'm.douban.cmliussss.com']);
    expect(new URL(list.mock.calls[0][0]).pathname).toBe(`/rexxar/api/v2/subject_collection/${collection}/items`);
    expect(fetchUpstream).not.toHaveBeenCalled();
  });

  it.each(['分类', '周榜'])('%s 在同一页、同一榜单按生效线路和自定义地址隔离缓存', async (kind) => {
    const load = (route: DoubanDataRoute) => kind === '分类' ? fetchDoubanRecommend('movie', '缓存', 50, 50, route) : fetchHotList('douban_movie_weekly', route);
    const routes: DoubanDataRoute[] = [{ proxy: 'direct' }, { proxy: 'cmliu-ali' }, { proxy: 'custom', proxyUrl: 'https://a.example/?url=' }, { proxy: 'custom', proxyUrl: 'https://b.example/?url=' }];
    for (const [i, route] of routes.entries()) {
      const row = { id: String(i), title: `条目${i}`, cover: 'https://img2.doubanio.com/a.jpg', cover_url: 'https://img2.doubanio.com/a.jpg' };
      list.mockResolvedValueOnce({ subjects: [row], subject_collection_items: [row] });
      expect((await load(route))[0].title).toBe(row.title);
    }
    expect((await load(routes[0]))[0].title).toBe('条目0');
    const host = kind === '分类' ? 'movie' : 'm';
    expect(list.mock.calls.map(([url]) => new URL(url).hostname)).toEqual([`${host}.douban.com`, `${host}.douban.cmliussss.com`, 'a.example', 'b.example']);
  });

  it('Bangumi 使用统一域名的 /calendar，列表和图片沿用 CDN，结果按星期缓存', async () => {
    list.mockResolvedValueOnce({ error: 'upstream error' }).mockResolvedValueOnce([
      { weekday: { id: 2 }, items: [{ id: 9, name: '新番', images: { large: 'https://lain.bgm.tv/pic/cover/l/b.jpg' } }] },
    ]);
    const days = await fetchBangumiCalendar();
    expect(days[2][0]).toMatchObject({ title: '新番', cover: 'https://img.doubanio.cmliussss.net/pic/cover/l/b.jpg' });
    expect(await fetchBangumiCalendar()).toEqual(days);
    expect(list.mock.calls.map(([url]) => url)).toEqual(['https://img.doubanio.cmliussss.net/calendar', 'https://img.doubanio.cmliussss.com/calendar']);
  });

  it('60S_API_BASE 仍只作用于百度热播', async () => {
    vi.stubEnv('60S_API_BASE', 'https://sixty.example');
    vi.mocked(fetchUpstream).mockResolvedValueOnce(Response.json({ data: [{ title: '剧名', cover: 'https://bdstatic.com/a.jpg' }] }));
    expect((await fetchHotList('baidu_teleplay', { proxy: 'direct' }))[0].cover).toBe('https://bdstatic.com/a.jpg');
    await fetchHotList('baidu_teleplay', { proxy: 'cmliu-ali' });
    expect(fetchUpstream).toHaveBeenCalledTimes(1);
    expect(fetchUpstream).toHaveBeenCalledWith('https://sixty.example/v2/baidu/teleplay', expect.anything());
    expect(list).not.toHaveBeenCalled();
  });
});
