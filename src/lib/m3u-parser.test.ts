import { describe, expect, it } from 'vitest';
import { normalizeStreamUrl, parseLivePlaylist, parseM3u } from './m3u-parser';

describe('parseLivePlaylist', () => {
  it('返回频道、分组与播放列表名称', () => {
    const playlist = parseLivePlaylist('#PLAYLIST:我的电视\n#EXTINF:-1 group-title="新闻",新闻台\nhttps://stream.example.com/news.m3u8');
    expect(playlist).toMatchObject({
      name: '我的电视',
      groups: ['新闻'],
      channels: [{ name: '新闻台', group: '新闻' }],
    });
  });
});

describe('normalizeStreamUrl', () => {
  it('相对地址按 base 解析', () => {
    expect(normalizeStreamUrl('/live/cctv1.m3u8', 'https://sub.example.com/playlist')).toBe(
      'https://sub.example.com/live/cctv1.m3u8'
    );
  });

  it('拒绝非 http(s) 协议', () => {
    expect(normalizeStreamUrl('rtp://239.1.1.1:5000')).toBeUndefined();
    expect(normalizeStreamUrl('udp://@239.1.1.1:5000')).toBeUndefined();
    expect(normalizeStreamUrl('rtsp://cam.local/stream')).toBeUndefined();
  });

  it('空串与非法地址返回 undefined', () => {
    expect(normalizeStreamUrl('')).toBeUndefined();
    expect(normalizeStreamUrl('  ')).toBeUndefined();
    expect(normalizeStreamUrl('not a url')).toBeUndefined();
  });
});

describe('parseM3u', () => {
  it('解析标准 M3U 属性', () => {
    const m3u = `#EXTM3U
#EXTINF:-1 tvg-id="cctv1" tvg-name="CCTV1" tvg-logo="https://img/logo1.png" group-title="央视",CCTV-1 综合
https://stream.example.com/cctv1.m3u8
#EXTINF:-1 tvg-id="cctv5" group-title="体育",CCTV-5 体育
https://stream.example.com/cctv5.m3u8`;
    const channels = parseM3u(m3u);
    expect(channels).toHaveLength(2);
    expect(channels[0]).toMatchObject({
      id: 'cctv1',
      name: 'CCTV-1 综合',
      url: 'https://stream.example.com/cctv1.m3u8',
      logo: 'https://img/logo1.png',
      group: '央视',
      tvgId: 'cctv1',
      rawName: 'CCTV1',
    });
    expect(channels[1].group).toBe('体育');
  });

  it('兼容属性写在标题后的非标准写法', () => {
    const m3u = `#EXTM3U
#EXTINF:-1,广东卫视 tvg-id="gdtv" group-title="卫视"
https://stream.example.com/gd.flv`;
    const channels = parseM3u(m3u);
    expect(channels).toHaveLength(1);
    expect(channels[0]).toMatchObject({
      id: 'gdtv',
      name: '广东卫视',
      group: '卫视',
      url: 'https://stream.example.com/gd.flv',
    });
  });

  it('EXTGRP 补充分组', () => {
    const m3u = `#EXTM3U
#EXTINF:-1,新闻频道
#EXTGRP:资讯
https://stream.example.com/news.m3u8`;
    expect(parseM3u(m3u)[0].group).toBe('资讯');
  });

  it('相对流地址按订阅 URL 解析', () => {
    const channels = parseM3u(
      '#EXTINF:-1,测试\nlive/a.m3u8',
      'https://cdn.example.com/list/index.m3u'
    );
    expect(channels[0].url).toBe('https://cdn.example.com/list/live/a.m3u8');
  });

  it('相对 logo 同样解析为绝对地址', () => {
    const channels = parseM3u(
      '#EXTINF:-1 tvg-logo="/logos/a.png",A\nhttps://x.example.com/a.m3u8',
      'https://cdn.example.com/'
    );
    expect(channels[0].logo).toBe('https://cdn.example.com/logos/a.png');
  });

  it('按 URL 去重，保留首个', () => {
    const m3u = `#EXTM3U
#EXTINF:-1,频道A
https://s.example.com/same.m3u8
#EXTINF:-1,频道A 高清
https://s.example.com/same.m3u8`;
    const channels = parseM3u(m3u);
    expect(channels).toHaveLength(1);
    expect(channels[0].name).toBe('频道A');
  });

  it('丢弃非 http(s) 流与无地址行', () => {
    const m3u = `#EXTM3U
#EXTINF:-1,组播源
rtp://239.3.1.1:5000
#EXTINF:-1,正常源
https://s.example.com/ok.m3u8`;
    const channels = parseM3u(m3u);
    expect(channels).toHaveLength(1);
    expect(channels[0].name).toBe('正常源');
  });

  it('无 EXTINF 的裸地址也能解析并生成兜底名称', () => {
    const channels = parseM3u('https://s.example.com/feeds/news.m3u8');
    expect(channels).toHaveLength(1);
    expect(channels[0].name).toBe('news');
    expect(channels[0].id).not.toBe('');
  });

  it('解析 TXT 的频道名与 #genre# 分组，保留查询参数和同名不同线路', () => {
    const text = `中国/China,#genre#
CCTV1,http://stream.example.com/jsy/p3.php?id=channel-1&uid=test-token
CCTV5+,http://stream.example.com/jsy/p3.php?id=channel-5-plus&uid=test-token
港澳,#genre#
無綫新聞台,https://stream.example.com/tvbnews.php?id=c
無綫新聞台,https://stream.example.com/tvbnews.php?id=inews
重复频道,http://stream.example.com/jsy/p3.php?id=channel-1&uid=test-token`;
    const channels = parseM3u(text, 'http://feed.example.com:1230/hsj_live.php?token=test');

    expect(channels).toHaveLength(4);
    expect(channels[0]).toMatchObject({
      name: 'CCTV1',
      url: 'http://stream.example.com/jsy/p3.php?id=channel-1&uid=test-token',
      group: '中国/China',
    });
    expect(channels[1]).toMatchObject({ name: 'CCTV5+', group: '中国/China' });
    expect(channels.slice(2).map((c) => c.group)).toEqual(['港澳', '港澳']);
    expect(channels[2].id).not.toBe(channels[3].id);
  });

  it('TXT 支持 BOM、CRLF、空白和地址中的逗号', () => {
    const channels = parseM3u(
      '\uFEFF CCTV1 , http://stream.example.com/live.php?ids=1,2&token=a%2Bb%3D \r\n',
      'http://feed.example.com/list.txt'
    );
    expect(channels).toHaveLength(1);
    expect(channels[0]).toMatchObject({
      name: 'CCTV1',
      url: 'http://stream.example.com/live.php?ids=1,2&token=a%2Bb%3D',
    });
    expect(channels[0].group).toBeUndefined();
  });

  it('恢复带反斜杠转义冒号的 TXT 播放地址', () => {
    const channels = parseM3u('CCTV1,http\\://stream.example.com/live.php?id=1');
    expect(channels).toHaveLength(1);
    expect(channels[0]).toMatchObject({
      name: 'CCTV1',
      url: 'http://stream.example.com/live.php?id=1',
    });
  });

  it('解析 jackTV 的 M3U 文件，保留台标、中文名和相同 tvg-id 的不同线路', () => {
    const m3u = `#EXTM3U x-tvg-url="https://epg.example.com/epg.xml.gz"
\#EXT-X-APTV-PREVIEW: FALSE
\#EXT-X-APTV-LATENCY: FALSE

\#EXTINF:-1 tvg-id="無綫新聞台" tvg-name="無綫新聞台" tvg-logo="/logo/無綫新聞台.png" group-title="iNEWS",無綫新聞台
https\://stream.example.com/tvbnews.php?id=c
#EXTINF:-1 tvg-id="無綫新聞台" tvg-name="無綫新聞台" tvg-logo="https://img.example.com/logo/無綫新聞台.png" group-title="iNEWS",無綫新聞台國際版
https://stream.example.com/tvbnews.php?id=inews

#EXTINF:-1 tvg-id="翡翠台" tvg-name="翡翠台" group-title="Juli-God",翡翠台
https://cdn.example.com/163189/fct
#EXTINF:-1 tvg-id="翡翠台" tvg-name="翡翠台" group-title="Juli-God",翡翠台 4K「字幕」
https://cdn.example.com/163189/fct4k
#EXTINF:-1 tvg-id="翡翠台" tvg-name="翡翠台" group-title="Juli-God",翡翠台「字幕」
https://cdn.example.com/163189/fct2
#EXTINF:-1 tvg-id="翡翠台" group-title="Juli-God",翡翠台「WebVTT字幕」`;
    const channels = parseM3u(m3u, 'https://feed.example.com/jackTV.m3u');

    expect(channels).toHaveLength(5);
    expect(channels[0]).toMatchObject({
      name: '無綫新聞台',
      tvgId: '無綫新聞台',
      rawName: '無綫新聞台',
      group: 'iNEWS',
      logo: new URL('/logo/無綫新聞台.png', 'https://feed.example.com').href,
    });
    expect(channels[1].name).toBe('無綫新聞台國際版');
    expect(channels.slice(2).map((c) => [c.name, c.url, c.group])).toEqual([
      ['翡翠台', 'https://cdn.example.com/163189/fct', 'Juli-God'],
      ['翡翠台 4K「字幕」', 'https://cdn.example.com/163189/fct4k', 'Juli-God'],
      ['翡翠台「字幕」', 'https://cdn.example.com/163189/fct2', 'Juli-God'],
    ]);
  });

  it('TXT 的非法地址和错误文本不会借订阅地址变成相对频道', () => {
    const text = `中国/China,#genre#
组播,udp://239.1.1.1:1234
损坏频道,not a url
订阅已失效
<html>Forbidden</html>`;
    expect(parseM3u(text, 'http://feed.example.com/list.txt')).toEqual([]);
  });

  it('裸地址的查询串有逗号时不会被误判为 TXT', () => {
    const url = 'https://stream.example.com/live.php?ids=1,2&token=test';
    expect(parseM3u(url, 'https://feed.example.com/list.m3u')[0].url).toBe(url);
  });

  it('无 tvg-id 时由 URL 生成稳定 id', () => {
    const a = parseM3u('#EXTINF:-1,X\nhttps://s.example.com/x.m3u8');
    const b = parseM3u('#EXTINF:-1,X\nhttps://s.example.com/x.m3u8');
    expect(a[0].id).toBe(b[0].id);
  });

  it('空输入与异常输入不抛错', () => {
    expect(parseM3u('')).toEqual([]);
    expect(parseM3u('随便一段文本\n没有地址')).toEqual([]);
    expect(parseM3u('#EXTINF:-1,孤儿频道')).toEqual([]);
  });
});
