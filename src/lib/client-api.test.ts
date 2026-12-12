import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './client-api';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('直播订阅获取方式', () => {
  it('直连模式由浏览器请求源站并解析列表，不经过本站 API', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        ['#PLAYLIST:新闻频道', '#EXTINF:-1 group-title="新闻",新闻台', 'https://stream.example.com/news.m3u8'].join('\n')
      )
    );

    const playlist = await api.livePlaylist('https://feed.example.com/list.m3u', false, undefined, 'direct');

    expect(fetchMock).toHaveBeenCalledWith('https://feed.example.com/list.m3u', {
      signal: undefined,
      cache: 'no-store',
      mode: 'cors',
    });
    expect(playlist).toMatchObject({
      name: '新闻频道',
      groups: ['新闻'],
      channels: [{ name: '新闻台', url: 'https://stream.example.com/news.m3u8' }],
    });
  });

  it('直连遇到浏览器跨域或网络错误时提示切换代理', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(api.livePlaylist('https://feed.example.com/list.m3u', false, undefined, 'direct')).rejects.toThrow(
      '可能未开放 CORS'
    );
  });

  it('HTTPS 页面不会尝试直连 HTTP 订阅', async () => {
    vi.stubGlobal('window', { location: { protocol: 'https:' } });

    await expect(api.livePlaylist('http://feed.example.com/list.m3u', false, undefined, 'direct')).rejects.toThrow(
      '浏览器会拦截直连 HTTP 订阅'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('代理模式继续请求本站直播列表接口', async () => {
    fetchMock.mockResolvedValue(Response.json({ channels: [], groups: [] }));

    await api.livePlaylist('https://feed.example.com/list.m3u');

    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/live/playlist?');
  });
});

describe('CORSAPI Worker 测试', () => {
  it('通过 Worker health、CORS 和共享密钥验证', async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true, authRequired: true }));

    await expect(api.testVideoCorsApi('https://worker.example', 'secret')).resolves.toMatchObject({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith('https://worker.example/health', expect.objectContaining({
      headers: { Authorization: 'Bearer secret' },
      mode: 'cors',
    }));
  });

  it('将 Worker 密钥错误明确显示为验证失败', async () => {
    fetchMock.mockResolvedValue(new Response('Unauthorized', { status: 401 }));

    await expect(api.testVideoCorsApi('https://worker.example', 'wrong')).rejects.toThrow('Worker 密钥不匹配');
  });
});
