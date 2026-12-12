import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const state = vi.hoisted(() => ({
  body: '',
  status: 200,
}));

vi.mock('@/lib/api-guard', () => ({
  guardRequest: () => null,
  jsonError: (error: string, status = 400) =>
    Response.json({ error }, { status }),
}));

vi.mock('@/lib/ssrf', () => ({
  checkLiveUrlAllowed: async () => ({ ok: true }),
}));

vi.mock('@/lib/fetch-utils', () => ({
  fetchUpstream: async () => new Response(state.body, { status: state.status }),
}));

vi.mock('@/lib/live-cache', () => ({
  getLiveCache: () => undefined,
  setLiveCache: vi.fn(),
}));

function request(): Request {
  const params = new URLSearchParams({ url: 'https://live.example.com/list.m3u' });
  return new Request(`http://localhost/api/live/playlist?${params}`);
}

beforeEach(() => {
  state.body = '';
  state.status = 200;
});

describe('GET /api/live/playlist', () => {
  it('不会把错误页或不兼容内容当作成功的空频道列表', async () => {
    state.body = '<html><title>403 Forbidden</title></html>';

    const res = await GET(request());

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({
      error: '订阅地址返回了网页而不是直播列表，源站可能拒绝了当前请求',
    });
  });

  it('仍支持无 EXTINF 的裸 HTTP(S) 频道地址', async () => {
    state.body = 'https://stream.example.com/news.m3u8';

    const res = await GET(request());

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      channels: [{ url: 'https://stream.example.com/news.m3u8' }],
    });
  });

  it('接受按频道名、地址和 #genre# 分组编排的 TXT 列表', async () => {
    state.body = '中国/China,#genre#\nCCTV1,http://stream.example.com/live.php?id=1&token=test';

    const res = await GET(request());

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      channels: [{ name: 'CCTV1', group: '中国/China', url: 'http://stream.example.com/live.php?id=1&token=test' }],
      groups: ['中国/China'],
    });
  });
});
