import type { LiveChannel, LivePlaylistResponse } from './types';

/**
 * M3U / M3U8 与「频道名,地址」TXT 直播列表解析。
 *
 * 兼容两种常见写法：
 * - 标准：`#EXTINF:-1 tvg-id="cctv1" tvg-logo="..." group-title="央视",CCTV-1`
 * - 非标准（属性写在标题后）：`#EXTINF:-1,CCTV-1 tvg-id="cctv1"`
 * 另支持 `#EXTGRP:分组名` 补充分组（属性缺失时的常见替代写法）。
 *
 * 解析为单趟扫描（O(n)），频道按 URL 去重，仅保留 http(s) 流地址
 * （rtp:// udp:// rtsp:// 等浏览器无法播放的协议直接丢弃）。
 */

const ATTR_RE = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
const ATTR_STRIP_RE = /[a-zA-Z0-9_-]+="[^"]*"/g;
const HTTP_URL_PREFIX_RE = /^(https?)\\+:/i;

/** 由任意字符串生成稳定的短 id（djb2 变体，与 store.ts subKeyPrefix 同风格） */
function stableId(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) h = ((h << 5) + h + input.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** 相对地址按订阅 URL 解析为绝对地址；仅放行 http(s) */
export function normalizeStreamUrl(raw: string, baseUrl?: string): string | undefined {
  // 少数 TXT/M3U 导出会把协议冒号写成 `http\://`，先恢复为标准 URL。
  const trimmed = raw.trim().replace(HTTP_URL_PREFIX_RE, '$1:');
  if (!trimmed) return undefined;
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return undefined;
    return resolved.href;
  } catch {
    return undefined;
  }
}

/** URL 无名时的兜底名称：取路径末段，decode 后仍空则用主机名 */
function nameFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const last = u.pathname.split('/').filter(Boolean).pop();
    if (last) {
      const decoded = decodeURIComponent(last).replace(/\.(m3u8?|flv|ts|mp4)$/i, '');
      if (decoded) return decoded;
    }
    return u.hostname;
  } catch {
    return '未命名频道';
  }
}

interface ExtinfContext {
  attrs: Record<string, string>;
  title: string;
  /** #EXTGRP 补充的分组（EXTINF 自身带 group-title 时忽略） */
  extGroup: string;
}

export function parseM3u(content: string, baseUrl?: string): LiveChannel[] {
  const channels: LiveChannel[] = [];
  if (!content) return channels;

  const seen = new Set<string>();
  let ctx: ExtinfContext | null = null;
  let txtGroup: string | undefined;
  // 没有 M3U 指令时，只把绝对 HTTP(S) 地址当作裸频道，避免错误提示文本借 baseUrl 变成相对频道。
  const hasM3uDirectives = /#EXT(?:M3U|INF|GRP)/i.test(content);

  const addChannel = (
    rawUrl: string,
    current: ExtinfContext | null,
    fallbackName?: string,
    fallbackGroup?: string
  ) => {
    const url = normalizeStreamUrl(rawUrl, baseUrl);
    if (!url || seen.has(url)) return;

    const attrs = current?.attrs ?? {};
    const tvgId = attrs['tvg-id'] || undefined;
    const logo = attrs['tvg-logo'] ? normalizeStreamUrl(attrs['tvg-logo'], baseUrl) : undefined;
    const name = current?.title || fallbackName || nameFromUrl(url);
    seen.add(url);
    channels.push({
      id: tvgId || stableId(url),
      name,
      url,
      logo,
      group: attrs['group-title'] || current?.extGroup || fallbackGroup,
      tvgId,
      rawName: attrs['tvg-name'] || undefined,
    });
  };

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^\uFEFF/, '').replace(/^\\(?=#)/, '');
    if (!line) continue;

    if (line.toUpperCase().startsWith('#EXTINF')) {
      const attrs: Record<string, string> = {};
      ATTR_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = ATTR_RE.exec(line))) attrs[m[1].toLowerCase()] = m[2].trim();

      // 移除属性片段后取首个逗号之后的文本为显示名
      const stripped = line.replace(ATTR_STRIP_RE, '').replace(/^#EXTINF\s*:\s*/i, '');
      const commaIdx = stripped.indexOf(',');
      const title = (commaIdx >= 0 ? stripped.slice(commaIdx + 1) : stripped)
        .trim()
        .replace(/^"+|"+$/g, '');

      ctx = { attrs, title, extGroup: '' };
      continue;
    }

    if (line.toUpperCase().startsWith('#EXTGRP:')) {
      const g = line.slice('#EXTGRP:'.length).trim();
      if (ctx && g && !ctx.attrs['group-title']) ctx.extGroup = g;
      continue;
    }

    // 常见 TXT 直播格式：`分组,#genre#`。分组会作用到后续频道，直到下一个分组。
    const genreMatch = /^(.+?)\s*,\s*#genre#\s*$/i.exec(line);
    if (genreMatch) {
      txtGroup = genreMatch[1].trim() || undefined;
      ctx = null;
      continue;
    }

    if (line.startsWith('#')) continue; // 其余指令（#EXTVLCOPT 等）忽略

    // TXT 频道格式：首次逗号分隔名称，后面的全部内容保留为 URL（查询串可能含逗号）。
    const comma = line.indexOf(',');
    if (comma > 0) {
      const txtName = line.slice(0, comma).trim();
      const txtRawUrl = line.slice(comma + 1).trim();
      if (txtName && /^https?:\/\//i.test(txtRawUrl.replace(/^\uFEFF/, '').replace(HTTP_URL_PREFIX_RE, '$1:'))) {
        addChannel(txtRawUrl, null, txtName, txtGroup);
        ctx = null;
        continue;
      }
    }

    // 非注释行即流地址
    const cur = ctx;
    ctx = null;
    if (!hasM3uDirectives && !/^https?:\/\//i.test(line.replace(HTTP_URL_PREFIX_RE, '$1:'))) continue;
    addChannel(line, cur, undefined, txtGroup);
  }

  return channels;
}

/** 解析完整订阅响应，供浏览器直连和服务端代理共用。 */
export function parseLivePlaylist(content: string, baseUrl?: string): LivePlaylistResponse {
  const channels = parseM3u(content, baseUrl);
  const groups = [...new Set(channels.map((channel) => channel.group).filter((group): group is string => Boolean(group)))].sort(
    (a, b) => a.localeCompare(b, 'zh')
  );
  const name = content.match(/^#PLAYLIST:(.+)$/m)?.[1]?.trim();
  return { name: name || undefined, channels, groups };
}
