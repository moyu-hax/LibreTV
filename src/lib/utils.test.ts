import { describe, expect, it } from 'vitest';
import { buildImageCandidates, buildImageUrl } from './utils';

describe('buildImageUrl', () => {
  it('proxy 模式走查询串形式（路径形式会被 EdgeOne 等网关归一化破坏）', () => {
    expect(buildImageUrl('https://img3.doubanio.com/a.jpg', 'proxy', '')).toBe(
      '/api/proxy?url=' + encodeURIComponent('https://img3.doubanio.com/a.jpg')
    );
  });

  it('direct 与 custom 模式', () => {
    expect(buildImageUrl('https://x.com/a.jpg', 'direct', '')).toBe('https://x.com/a.jpg');
    expect(buildImageUrl('https://x.com/a.jpg', 'custom', 'https://p.example.com/?u=')).toBe(
      'https://p.example.com/?u=' + encodeURIComponent('https://x.com/a.jpg')
    );
    expect(buildImageUrl(undefined, 'proxy', '')).toBeUndefined();
  });
});

describe('buildImageCandidates', () => {
  const DOUBAN = 'https://img3.doubanio.com/view/photo/m/poster.jpg';
  const tencent = 'https://img.doubanio.cmliussss.net/view/photo/m/poster.jpg';
  const ali = 'https://img.doubanio.cmliussss.com/view/photo/m/poster.jpg';
  const proxy = (url: string) => '/api/proxy?url=' + encodeURIComponent(url);

  it.each([DOUBAN, tencent, ali, '//img.doubanio.com/view/photo/m/poster.jpg'])(
    '原图或已改写的封面 %s 都按两条 CDN 线路加载', (input) => {
      expect(buildImageCandidates(input, 'direct', '')).toEqual([tencent, ali, proxy(tencent)]);
    });

  it('direct 模式非豆瓣图：直连 → 内置代理（无镜像候选）', () => {
    expect(buildImageCandidates('https://bdstatic.com/x.jpg', 'direct', '')).toEqual([
      'https://bdstatic.com/x.jpg',
      '/api/proxy?url=' + encodeURIComponent('https://bdstatic.com/x.jpg'),
    ]);
  });

  it('镜像改写不命中 img\\d+ 子域时去重，不产生重复候选', () => {
    const cands = buildImageCandidates('https://doubanio.com/a.jpg', 'direct', '');
    expect(new Set(cands).size).toBe(cands.length);
    expect(cands[0]).toBe('https://doubanio.com/a.jpg');
  });

  it('proxy 模式的上游和回退也只使用 CDN', () => {
    expect(buildImageCandidates(DOUBAN, 'proxy', '')).toEqual([proxy(tencent), proxy(ali), tencent, ali]);
  });

  it('保留图片查询参数，不改写其他域名路径或查询中的豆瓣地址', () => {
    expect(buildImageCandidates(`${DOUBAN}?w=90`, 'direct', '')[0]).toBe(`${tencent}?w=90`);
    const other = `https://img.example/poster?from=${DOUBAN}`;
    expect(buildImageCandidates(other, 'direct', '')).toEqual([other, proxy(other)]);
  });

  it('proxy 模式非豆瓣图：内置代理 → 直连', () => {
    expect(buildImageCandidates('https://bdstatic.com/x.jpg', 'proxy', '')).toEqual([
      '/api/proxy?url=' + encodeURIComponent('https://bdstatic.com/x.jpg'),
      'https://bdstatic.com/x.jpg',
    ]);
  });

  it('custom 模式为单一候选（模板错误显式暴露，不静默回退）', () => {
    expect(buildImageCandidates(DOUBAN, 'custom', 'https://p.example.com/?u=')).toEqual(['https://p.example.com/?u=' + encodeURIComponent(tencent)]);
    expect(buildImageCandidates(undefined, 'direct', '')).toEqual([]);
  });
});
