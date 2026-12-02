import { describe, expect, it } from 'vitest';
import { activeDoubanDataRoute, doubanDataUrls, doubanPosterUrls, readDoubanDataRoute, type DoubanImageProxy } from './douban-proxy';

describe('豆瓣线路', () => {
  const parse = (params: Record<string, string>) => readDoubanDataRoute(new URLSearchParams(params));
  it('无参数默认腾讯，非自定义线路不携带存过的自定义地址', () => {
    expect(parse({})).toEqual({ proxy: 'cmliu-tencent' });
    expect(parse({ proxy: 'direct', proxyUrl: 'https://ignore.example' })).toEqual({ proxy: 'direct' });
    expect(activeDoubanDataRoute({ mode: 'direct', customUrl: 'https://ignore.example' })).toEqual({ proxy: 'direct' });
  });

  it('拒绝未知模式、空地址、非 HTTPS 和带凭据的自定义前缀', () => {
    expect(parse({ proxy: 'unknown' })).toBeNull();
    for (const proxyUrl of ['', 'relative', 'http://proxy.example', 'https://me:pw@proxy.example', 'https://proxy.example/#x']) {
      expect(parse({ proxy: 'custom', proxyUrl })).toBeNull();
    }
    expect(parse({ proxy: 'custom', proxyUrl: ' https://proxy.example ' })).toEqual({ proxy: 'custom', proxyUrl: 'https://proxy.example/' });
  });

  it.each(['movie', 'm'] as const)('%s：分类与周榜的路径及查询完整透传', (host) => {
    const path = '/items?tag=A%26B&page=2';
    const orig = `https://${host}.douban.com${path}`;
    expect(doubanDataUrls(host, path, { proxy: 'direct' })).toEqual([orig]);
    expect(doubanDataUrls(host, path, { proxy: 'cmliu-ali' })).toEqual([`https://${host}.douban.cmliussss.com${path}`, `https://${host}.douban.cmliussss.net${path}`]);
    expect(doubanDataUrls(host, path, { proxy: 'cmliu-unified' })).toEqual([`https://img.doubanio.cmliussss.net${path}`]);
    expect(doubanDataUrls(host, path, { proxy: 'zwei' })).toEqual(['https://ciao-cors.is-an.org/' + encodeURIComponent(orig)]);
    expect(doubanDataUrls(host, path, { proxy: 'custom', proxyUrl: 'https://proxy.example/?url=' })).toEqual(['https://proxy.example/?url=' + encodeURIComponent(orig)]);
  });

  it('七种海报线路各自使用原始图址，非豆瓣图片不被重写', () => {
    const path = '/view/photo/p.jpg?w=90&h=100';
    const original = 'https://img9.doubanio.com' + path;
    const tencent = 'https://img.doubanio.cmliussss.net' + path;
    const ali = 'https://img.doubanio.cmliussss.com' + path;
    const customUrl = 'https://proxy.example/?url=';
    const images = (mode: DoubanImageProxy) => doubanPosterUrls(original, { mode, customUrl });
    expect(images('cmliu-tencent')).toEqual([tencent, ali]);
    expect(images('cmliu-ali')).toEqual([ali, tencent]);
    expect(images('direct')).toEqual([original]);
    expect(images('server')).toEqual(['/api/proxy?url=' + encodeURIComponent(original)]);
    expect(images('img3')).toEqual(['https://img3.doubanio.com' + path]);
    expect(images('baidu')).toEqual(['https://image.baidu.com/search/down?url=' + encodeURIComponent(original)]);
    expect(images('custom')).toEqual([customUrl + encodeURIComponent(original)]);
    const other = 'https://example.org/image?from=' + original;
    expect(doubanPosterUrls(other, { mode: 'custom', customUrl })).toEqual([other]);
  });
});
