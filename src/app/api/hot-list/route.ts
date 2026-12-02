import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { fetchHotList, isHotListId } from '@/lib/douban-weekly';
import { readDoubanDataRoute } from '@/lib/douban-proxy';

export const runtime = 'nodejs';

/** 百度热播剧使用独立的 60s 接口，不读取豆瓣线路。 */
export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  const params = new URL(req.url).searchParams;
  const id = params.get('id') || '';
  if (!isHotListId(id)) {
    return NextResponse.json({ error: `未知榜单: ${id.slice(0, 30)}` }, { status: 400 });
  }
  const route = id === 'baidu_teleplay' ? undefined : readDoubanDataRoute(params);
  if (route === null) return NextResponse.json({ error: '豆瓣数据线路或自定义 HTTPS 代理地址无效' }, { status: 400 });

  try {
    const items = await fetchHotList(id, route);
    return NextResponse.json({ items });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '榜单获取失败' },
      { status: 502 }
    );
  }
}
