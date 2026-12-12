import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('./api-guard', () => ({ guardRequest: () => null, jsonError: vi.fn() }));
vi.mock('./ssrf', () => ({ isValidProxyUrl: () => true, isBlockedByDNS: async () => false, checkLiveUrlAllowed: vi.fn() }));
vi.mock('./fetch-utils', () => ({ fetchWithSafeRedirects: mocks.fetch }));

import { handleProxyRequest } from './proxy-handlers';

beforeEach(() => mocks.fetch.mockReset());

describe('点播代理', () => {
  it('带签名且 Content-Type 错误的清单也重写，并将 Referer 传至 key/init/分片', async () => {
    const target = 'https://cdn.test/master.m3u8?token=abc';
    mocks.fetch.mockResolvedValue({ res: new Response('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:1,\nseg.ts', { headers: { 'content-type': 'text/plain' } }), finalUrl: 'https://cdn.test/redirect/master.m3u8?token=abc' });
    const req = new Request(`https://app.test/api/proxy?referer=${encodeURIComponent('https://cms.test/')}&url=${encodeURIComponent(target)}`);
    const response = await handleProxyRequest(req, target);
    const text = await response.text();
    const prefix = '/api/proxy?referer=' + encodeURIComponent('https://cms.test/') + '&url=';
    for (const path of ['key.bin', 'init.mp4', 'seg.ts']) expect(text).toContain(prefix + encodeURIComponent(`https://cdn.test/redirect/${path}`));
    expect(response.headers.get('content-type')).toContain('mpegurl');
    expect(mocks.fetch.mock.calls[0][1].headers.Referer).toBe('https://cms.test/');
    expect(mocks.fetch.mock.calls[0][1].signal).toBe(req.signal);
    expect(mocks.fetch.mock.calls[0][2]).toEqual({ headerTimeoutMs: 8000 });
  });

  it('支持 Range，并保持响应体流式转发，错误响应不缓存', async () => {
    mocks.fetch.mockResolvedValue({ res: new Response('bytes', { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-4/10' } }), finalUrl: 'https://cdn.test/video.mp4' });
    const response = await handleProxyRequest(new Request('https://app.test/api/proxy', { headers: { range: 'bytes=0-4' } }), 'https://cdn.test/video.mp4');
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 0-4/10');
    expect(mocks.fetch.mock.calls[0][1].headers.Range).toBe('bytes=0-4');
    expect(await response.text()).toBe('bytes');
    mocks.fetch.mockResolvedValue({ res: new Response('denied', { status: 403 }), finalUrl: 'https://cdn.test/seg.ts' });
    const denied = await handleProxyRequest(new Request('https://app.test/api/proxy'), 'https://cdn.test/seg.ts');
    expect(denied.headers.get('cache-control')).toBe('no-store');
  });
});
