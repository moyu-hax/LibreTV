import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { checkUpstreamAllowed } from '@/lib/ssrf';
import { fetchUpstream } from '@/lib/fetch-utils';
import { cmsApiUrl, cmsRequestHeaders, isCmsCatalogPage } from '@/lib/cms-parser';

export const runtime = 'nodejs';

/** 用轻量目录首页测活，不让任一固定关键词的命中数代表片库是否可用。 */
export async function POST(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  let url = '';
  try {
    const body = (await req.json()) as { url?: string };
    url = (body.url || '').trim();
  } catch {
    return NextResponse.json({ error: '请求格式错误' }, { status: 400 });
  }
  if (!/^https?:\/\//.test(url)) {
    return NextResponse.json({ error: '无效的源地址' }, { status: 400 });
  }

  const verdict = await checkUpstreamAllowed(url);
  if (!verdict.ok) {
    return NextResponse.json({ ok: false, ms: 0, error: verdict.reason });
  }

  const start = Date.now();
  try {
    const res = await fetchUpstream(cmsApiUrl(url, { ac: 'list', pg: '1' }), {
      timeoutMs: 6000,
      headers: cmsRequestHeaders(),
    });
    const ms = Date.now() - start;
    if (!res.ok) {
      return NextResponse.json({ ok: false, ms, error: `HTTP ${res.status}` });
    }
    const data = await res.json();
    if (!isCmsCatalogPage(data)) return NextResponse.json({ ok: false, ms, error: '接口未返回有效的影片目录' });
    return NextResponse.json({ ok: true, ms, count: data.list.length });
  } catch (err) {
    return NextResponse.json({
      ok: false,
      ms: Date.now() - start,
      error: err instanceof Error ? (err.name === 'TimeoutError' || err.name === 'AbortError' ? '超时' : err.message) : '请求失败',
    });
  }
}
