import { NextResponse } from 'next/server';
import { guardRequest, jsonError } from '@/lib/api-guard';
import { normalizeTitle } from '@/lib/cms-parser';
import { danmakuService } from '@/lib/danmaku-service';
import { DEFAULT_DANMAKU_TIMEOUT, DEFAULT_DANMAKU_URL, parsePersonalDanmakuConfig, type DanmakuServiceConfig } from '@/lib/danmaku-config';
import { checkUpstreamAllowed } from '@/lib/ssrf';

export const runtime = 'nodejs';
export const maxDuration = 60;

async function handle(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;
  const params = new URL(req.url).searchParams;
  const action = params.get('action') || 'auto';
  const title = (params.get('title') || '').trim();
  const year = params.get('year');
  const id = Number(params.get(action === 'auto' ? 'episode' : 'id'));
  const validId = Number.isSafeInteger(id) && id > 0;
  if (!['auto', 'search', 'episodes', 'comments'].includes(action)) return jsonError('未知弹幕操作', 400);
  if ((action === 'auto' || action === 'search') && !title) return jsonError('需要输入片名', 400);
  if (action !== 'search' && !validId) return jsonError('无效的作品或剧集编号', 400);

  let config: DanmakuServiceConfig;
  if (req.method === 'POST') {
    const body: unknown = await req.json().catch(() => null);
    try {
      config = parsePersonalDanmakuConfig(body);
    } catch (err) {
      return jsonError(err instanceof Error ? err.message : '个人弹幕配置无效', 400);
    }
    const allowed = await checkUpstreamAllowed(config.baseUrl);
    if (!allowed.ok) return jsonError(allowed.reason, 400);
  } else {
    const token = process.env.DANMU_API_TOKEN?.trim();
    if (!token) return jsonError('站点未预置弹幕服务，请在设置 → 源管理 → 弹幕服务中填写个人配置', 424);
    const seconds = Number(process.env.DANMU_TIMEOUT_SECONDS);
    config = {
      baseUrl: (process.env.DANMU_API_URL?.trim() || DEFAULT_DANMAKU_URL).replace(/\/+$/, ''), token,
      timeoutSeconds: Number.isInteger(seconds) && seconds >= 1 && seconds <= 60 ? seconds : DEFAULT_DANMAKU_TIMEOUT,
    };
  }
  const { baseUrl, token, timeoutSeconds: seconds } = config;
  const timeout = AbortSignal.timeout(seconds * 1000);
  const upstream = danmakuService(baseUrl, token, AbortSignal.any([req.signal, timeout]));

  try {
    if (action === 'episodes') return NextResponse.json({ episodes: await upstream.episodes(id) });
    if (action === 'comments') return NextResponse.json({ comments: await upstream.comments(id) });
    const works = await upstream.search(title);
    if (action === 'search') return NextResponse.json({ works });

    const wanted = normalizeTitle(title);
    const matches = works.filter((work) => normalizeTitle(work.title.replace(/\s*(?:[(（]\d{4}[)）]|【|\sfrom\s).*$/i, '')) === wanted);
    const work = year ? matches.find((w) => w.year === year) ?? matches.find((w) => !w.year) : matches[0];
    const missing = { match: null, comments: [] };
    if (!work) return NextResponse.json(missing);
    const episodes = await upstream.episodes(work.id);
    const ep = episodes.some((e) => e.number !== null) ? episodes.find((e) => e.number === id) : episodes[id - 1];
    if (!ep) return NextResponse.json(missing);
    return NextResponse.json({ match: { title: work.title, episode: ep.title }, comments: await upstream.comments(ep.id) });
  } catch {
    // 上游地址含 Token，错误响应不透传上游正文或 URL。
    return timeout.aborted ? jsonError(`弹幕请求超时（${seconds} 秒）`, 504) : jsonError('弹幕服务请求失败', 502);
  }
}

export { handle as GET, handle as POST };
