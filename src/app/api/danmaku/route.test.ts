import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_COOKIE, signSession } from '@/lib/auth';
import { GET, POST } from './route';

const upstream = vi.fn<typeof fetch>();
const request = (episode = '2', year = '2018', login = true) => new Request(
  `https://local.test/api/danmaku?${new URLSearchParams({ title: '斗罗大陆', year, episode })}`,
  { headers: login ? { cookie: `${SESSION_COOKIE}=${signSession().token}` } : {} },
);
const title = '斗罗大陆(2018)【动漫】from 360';
const manualRequest = (params: string, login = true) => new Request(`https://local.test/api/danmaku?${params}`, {
  headers: login ? { cookie: `${SESSION_COOKIE}=${signSession().token}` } : {},
});
const works = { animes: [
  { animeId: 1, animeTitle: '斗罗大陆Ⅱ绝世唐门(2018)' },
  { animeId: 2, animeTitle: '斗罗大陆(2021)' },
  { animeId: 3, animeTitle: title },
] };

beforeEach(() => {
  vi.stubEnv('PASSWORD', 'test-password');
  vi.stubEnv('DANMU_API_URL', 'https://danmu.example/');
  vi.stubEnv('DANMU_API_TOKEN', 'fixture-token');
  vi.stubEnv('DANMU_TIMEOUT_SECONDS', '');
  vi.stubGlobal('fetch', upstream.mockReset());
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('个人弹幕服务与站点配置隔离', () => {
  // 使用公网字面量，无需在测试中解析 DNS。
  const config = { baseUrl: 'https://93.184.215.14/custom/', token: 'my-token', timeoutSeconds: 12 };
  const post = (body: unknown, loggedIn = true, params = 'action=search&title=test') => new Request(manualRequest(params, loggedIn), {
    method: 'POST', body: JSON.stringify(body),
  });

  it('站点未配置 Token 时仍可用个人服务，并使用个人超时', async () => {
    vi.stubEnv('DANMU_API_TOKEN', '');
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    upstream.mockResolvedValueOnce(Response.json({ animes: [] }));
    expect((await POST(post(config))).status).toBe(200);
    expect(String(upstream.mock.calls[0][0])).toBe('https://93.184.215.14/custom/my-token/api/v2/search/anime?keyword=test');
    expect(upstream.mock.calls[0][1]?.redirect).toBe('error');
    expect(timeout).toHaveBeenCalledWith(12_000);
  });

  it('个人地址缺少 Token 时绝不复用站点 Token；GET 也不接受个人地址', async () => {
    expect((await POST(post({ ...config, token: ' ' }))).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
    upstream.mockResolvedValueOnce(Response.json({ animes: [] }));
    await GET(manualRequest('action=search&title=test&baseUrl=https://other.example&token=other'));
    expect(String(upstream.mock.calls[0][0])).toContain('https://danmu.example/fixture-token/api/v2/');
  });

  it('未登录或无效的个人配置在访问上游之前返回', async () => {
    expect((await POST(post(config, false))).status).toBe(401);
    for (const body of [null, { ...config, baseUrl: 'http://example.org' }, { ...config, baseUrl: 'https://127.0.0.1' },
      { ...config, baseUrl: 'https://example.org/?token=secret' }, { ...config, timeoutSeconds: 61 }]) {
      expect((await POST(post(body))).status).toBe(400);
    }
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('手动匹配弹幕', () => {
  it.each(['action=search&title=剧名', 'action=episodes&id=1', 'action=comments&id=2'])(
    '%s 未登录不查询上游，也不透传上游错误', async (params) => {
      expect((await GET(manualRequest(params, false))).status).toBe(401);
      expect(upstream).not.toHaveBeenCalled();
      upstream.mockRejectedValueOnce(new Error('https://danmu.example/fixture-token'));
      const res = await GET(manualRequest(params));
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: '弹幕服务请求失败' });
    },
  );

  it.each(['action=search&title=%20', 'action=episodes', 'action=episodes&id=0', 'action=comments&id=abc', 'action=comments&id=1.5', 'action=unknown'])(
    '%s 无效参数不发起上游请求', async (params) => {
      expect((await GET(manualRequest(params))).status).toBe(400);
      expect(upstream).not.toHaveBeenCalled();
    },
  );

  it('搜索列出所有候选，不为候选预取剧集，也不返回上游地址', async () => {
    upstream.mockResolvedValueOnce(Response.json({ animes: [
      { animeId: 7, animeTitle: '同名', startDate: '2020-08-01', episodeCount: 8, imageUrl: 'https://danmu.example/fixture-token/cover' },
      { animeId: 8, animeTitle: '同名(2024)' }, { animeId: 0, animeTitle: '无效' },
    ] }));
    expect(await (await GET(manualRequest('action=search&title=同名'))).json()).toEqual({ works: [
      { id: 7, title: '同名', year: '2020', count: 8 }, { id: 8, title: '同名(2024)', year: '2024' },
    ] });
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('仅列出指定作品的剧集，保留显式集号与标题', async () => {
    upstream.mockResolvedValueOnce(Response.json({ bangumi: { episodes: [
      { episodeId: 70, episodeNumber: '2', episodeTitle: '二', url: 'https://danmu.example/fixture-token' }, { episodeId: 71 },
    ] } }));
    expect(await (await GET(manualRequest('action=episodes&id=7'))).json()).toEqual({ episodes: [
      { id: 70, number: 2, title: '二' }, { id: 71, number: null, title: '第 2 集' },
    ] });
    expect(upstream.mock.calls.map(([url]) => url)).toEqual(['https://danmu.example/fixture-token/api/v2/bangumi/7']);
  });

  it('直接读取所选剧集的弹幕，使用和自动匹配相同的格式', async () => {
    upstream.mockResolvedValueOnce(Response.json({ comments: [{ p: '1,5,255', m: '手选' }] }));
    expect(await (await GET(manualRequest('action=comments&id=70'))).json()).toEqual({
      comments: [{ time: 1, mode: 1, color: '#0000ff', text: '手选' }],
    });
    expect(upstream.mock.calls.map(([url]) => url)).toEqual(['https://danmu.example/fixture-token/api/v2/comment/70?format=json']);
  });
});
describe('点播弹幕', () => {
  it('鉴权、入参、Token 在发起上游请求前检查', async () => {
    expect((await GET(request('1', '', false))).status).toBe(401);
    expect((await GET(request('0'))).status).toBe(400);
    vi.stubEnv('DANMU_API_TOKEN', '');
    expect((await GET(request())).status).toBe(424);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('跳过续作和同名翻拍，按显式集号选集；三次请求共用一个截止时间', async () => {
    upstream.mockResolvedValueOnce(Response.json(works))
      .mockResolvedValueOnce(Response.json({ bangumi: { episodes: [
        { episodeId: 32, episodeNumber: '2', episodeTitle: '第二集' }, { episodeId: 31, episodeNumber: '1' },
      ] } }))
      .mockResolvedValueOnce(Response.json({ comments: [
        { p: '0,1,0,[qq]', m: ' 黑色 ' }, { p: '0.1,5,255', m: '上' }, { p: '0.9,4,16777215', m: '下' },
        { p: '0.99,1,0', m: '同一秒过密' }, { m: '无时间' }, { p: '-1,1,22', m: '负数' },
        { p: '99,1,0', m: '  ' }, { p: '900,1,bad', m: '后半集' },
      ] }));
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ match: { title, episode: '第二集' }, comments: [
      { time: 0, mode: 0, color: '#000000', text: '黑色' }, { time: 0.1, mode: 1, color: '#0000ff', text: '上' },
      { time: 0.9, mode: 2, color: '#ffffff', text: '下' }, { time: 900, mode: 0, color: '#ffffff', text: '后半集' },
    ] });
    const root = 'https://danmu.example/fixture-token/api/v2/';
    expect(upstream.mock.calls.map(([url]) => String(url))).toEqual([
      `${root}search/anime?keyword=${encodeURIComponent('斗罗大陆')}`, `${root}bangumi/3`, `${root}comment/32?format=json`,
    ]);
    expect(new Set(upstream.mock.calls.map(([, init]) => init?.signal)).size).toBe(1);
  });

  it('年份不匹配或缺集时不回退到其他作品或第一集', async () => {
    upstream.mockResolvedValueOnce(Response.json(works));
    expect(await (await GET(request('2', '1999'))).json()).toEqual({ match: null, comments: [] });
    upstream.mockResolvedValueOnce(Response.json(works))
      .mockResolvedValueOnce(Response.json({ bangumi: { episodes: [{ episodeId: 3, episodeNumber: '3' }] } }));
    expect(await (await GET(request())).json()).toEqual({ match: null, comments: [] });
    expect(upstream).toHaveBeenCalledTimes(3);
  });

  it('无集号的兼容实例按顺序选集，匹配成功但没有弹幕与匹配失败可区分', async () => {
    upstream.mockResolvedValueOnce(Response.json(works))
      .mockResolvedValueOnce(Response.json({ bangumi: { episodes: [{ episodeId: 1 }, { episodeId: 2 }] } }))
      .mockResolvedValueOnce(Response.json({ comments: [] }));
    expect(await (await GET(request())).json()).toEqual({ match: { title, episode: '第 2 集' }, comments: [] });
    expect(String(upstream.mock.calls[2][0])).toContain('/comment/2?format=json');
  });

  it('上游错误不当作零条弹幕，也不在响应中暴露 Token', async () => {
    upstream.mockResolvedValueOnce(Response.json({ success: false, errorMessage: 'fixture-token' }));
    const res = await GET(request());
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('fixture-token');
  });

  it('大列表跨全片取样，保留结尾且不把整个原始列表交给播放器', async () => {
    upstream.mockResolvedValueOnce(Response.json(works))
      .mockResolvedValueOnce(Response.json({ bangumi: { episodes: [{ episodeId: 1 }] } }))
      .mockResolvedValueOnce(Response.json({ comments: Array.from({ length: 12001 }, (_, i) => ({ p: `${i},1,0`, m: '弹幕' })) }));
    const { comments } = await (await GET(request('1'))).json();
    expect(comments.length).toBeLessThanOrEqual(4000);
    expect(comments[0].time).toBe(0);
    expect(comments.at(-1).time).toBe(12000);
  });

  it('默认 30 秒总超时，和服务错误的提示不同', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    upstream.mockRejectedValueOnce(new DOMException('aborted', 'AbortError'));
    const res = await GET(request());
    expect(timeout).toHaveBeenCalledWith(30_000);
    expect(res.status).toBe(504);
    expect(await res.json()).toEqual({ error: '弹幕请求超时（30 秒）' });
  });
});
