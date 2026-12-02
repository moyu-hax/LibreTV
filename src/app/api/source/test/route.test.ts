import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchUpstream } from '@/lib/fetch-utils';
import { POST } from './route';

vi.mock('@/lib/fetch-utils', () => ({ fetchUpstream: vi.fn() }));
vi.mock('@/lib/ssrf', () => ({ checkUpstreamAllowed: async () => ({ ok: true }) }));
vi.mock('@/lib/api-guard', () => ({ guardRequest: () => null }));

const base = 'https://cms.example.com/api.php/provide/vod';
const probe = (url = base) => POST(new Request('https://local.test/api/source/test', {
  method: 'POST', body: JSON.stringify({ url }),
}));

beforeEach(() => {
  vi.mocked(fetchUpstream).mockReset();
});

describe('点播源测活', () => {
  it('读取目录首页而非搜索 test；按响应内容识别，不依赖 Content-Type', async () => {
    vi.mocked(fetchUpstream).mockResolvedValue(new Response(JSON.stringify({
      code: 1, list: [{ vod_id: 1, vod_name: '第一部' }, { vod_id: 2, vod_name: '第二部' }],
    }), { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
    const res = await probe(`${base}?channel=tv&wd=old`);
    expect(await res.json()).toMatchObject({ ok: true, count: 2 });
    expect(fetchUpstream).toHaveBeenCalledTimes(1);
    expect(fetchUpstream).toHaveBeenCalledWith(`${base}?channel=tv&ac=list&pg=1`, expect.any(Object));
  });

  it('合法空目录表示可访问，HTTP 200 的错误对象不表示可用', async () => {
    vi.mocked(fetchUpstream).mockResolvedValueOnce(Response.json({ code: 1, pagecount: 0, list: [] }))
      .mockResolvedValueOnce(Response.json({ code: 0, msg: '关闭', list: [] }));
    expect(await (await probe()).json()).toMatchObject({ ok: true, count: 0 });
    expect(await (await probe()).json()).toMatchObject({ ok: false, error: '接口未返回有效的影片目录' });
  });
});
