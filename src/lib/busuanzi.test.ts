import { afterEach, expect, it, vi } from 'vitest';
import { recordPageView } from './busuanzi';

afterEach(() => vi.unstubAllGlobals());

it('counts only the page path and reuses the visitor identity returned by the instance', async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('window', {
    location: new URL('https://tv.example/live?url=private-stream#channel'),
    localStorage: { getItem: (key: string) => storage.get(key), setItem: (k: string, v: string) => storage.set(k, v) },
  });
  const counts = { site_pv: 10, site_uv: 6 };
  const fetchCount = vi.fn()
    .mockResolvedValueOnce(Response.json({ success: true, data: { ...counts, page_pv: 4, page_uv: 2 } }, {
      headers: { 'Set-Bsz-Identity': 'visitor-id' },
    }))
    .mockResolvedValueOnce(Response.json({ success: true, data: counts }));
  vi.stubGlobal('fetch', fetchCount);

  expect(await recordPageView()).toEqual(counts);
  expect(fetchCount).toHaveBeenCalledWith('https://busz.zone.id/api', {
    method: 'POST', credentials: 'omit', referrerPolicy: 'origin',
    headers: { 'x-bsz-referer': 'https://tv.example/live' },
  });
  expect(await recordPageView()).toEqual(counts);
  expect(fetchCount).toHaveBeenLastCalledWith('https://busz.zone.id/api', expect.objectContaining({
    headers: { 'x-bsz-referer': 'https://tv.example/live', Authorization: 'Bearer visitor-id' },
  }));
});

it('leaves counters unavailable when the provider rejects a visit or omits a metric', async () => {
  vi.stubGlobal('window', { location: new URL('https://tv.example/'), localStorage: { getItem: () => null } });
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ success: true, data: { site_pv: 2 } })));

  expect(await recordPageView()).toBeNull();
  expect(await recordPageView()).toBeNull();
});
