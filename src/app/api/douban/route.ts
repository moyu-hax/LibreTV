import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { fetchDoubanRecommend } from '@/lib/douban';
import { readDoubanDataRoute } from '@/lib/douban-proxy';

export const runtime = 'nodejs';

/** 首页豆瓣分类与分页共用用户选择的线路。 */
export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  const url = new URL(req.url);
  const type = url.searchParams.get('type') === 'tv' ? 'tv' : 'movie';
  const tag = (url.searchParams.get('tag') || '热门').slice(0, 20);
  const pageStart = Math.max(0, parseInt(url.searchParams.get('pageStart') || '0', 10) || 0);
  const pageSize = Math.min(50, Math.max(1, parseInt(url.searchParams.get('pageSize') || '25', 10) || 25));
  const route = readDoubanDataRoute(url.searchParams);
  if (!route) return NextResponse.json({ error: '豆瓣数据线路或自定义 HTTPS 代理地址无效' }, { status: 400 });

  try {
    const items = await fetchDoubanRecommend(type, tag, pageStart, pageSize, route);
    return NextResponse.json({ items });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '豆瓣推荐获取失败' },
      { status: 502 }
    );
  }
}
