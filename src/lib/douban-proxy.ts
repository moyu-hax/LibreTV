import { CMLIUSSSS_DOMAINS } from './cmliussss';

const tencent = { value: 'cmliu-tencent', label: '豆瓣 CDN By CMLiussss（腾讯云）' } as const;
const ali = { value: 'cmliu-ali', label: '豆瓣 CDN By CMLiussss（阿里云）' } as const;
const custom = { value: 'custom', label: '自定义代理' } as const;
export const DEFAULT_DOUBAN_PROXY = tencent.value;

export const DOUBAN_DATA_PROXIES = [
  { value: 'direct', label: '直连（服务器直接请求豆瓣）' },
  { value: 'zwei', label: 'Cors Proxy By Zwei' },
  tencent, ali, { value: 'cmliu-unified', label: '豆瓣 CDN By CMLiussss（统一域名）' }, custom,
] as const;
export const DOUBAN_IMAGE_PROXIES = [
  { value: 'direct', label: '直连（浏览器直接请求豆瓣）' },
  { value: 'server', label: '服务器代理' },
  { value: 'img3', label: '豆瓣官方 CDN（img3）' },
  tencent, ali, { value: 'baidu', label: '百度图片代理' }, custom,
] as const;

export type DoubanDataProxy = (typeof DOUBAN_DATA_PROXIES)[number]['value'];
export type DoubanImageProxy = (typeof DOUBAN_IMAGE_PROXIES)[number]['value'];
export type ProxyPreference<T> = { mode: T; customUrl: string };
export type DoubanDataRoute = { proxy: Exclude<DoubanDataProxy, 'custom'> } | { proxy: 'custom'; proxyUrl: string };

export function activeDoubanDataRoute({ mode, customUrl }: ProxyPreference<DoubanDataProxy>): DoubanDataRoute {
  return mode === 'custom' ? { proxy: mode, proxyUrl: customUrl } : { proxy: mode };
}

/** LunaTV 的自定义代理使用前缀，后面追加一次编码的原始 URL。 */
export function customProxyPrefix(input: string): string | null {
  const url = URL.canParse(input) ? new URL(input) : null;
  return url?.protocol === 'https:' && !url.username && !url.password && !url.hash ? url.href : null;
}

export function readDoubanDataRoute(params: URLSearchParams): DoubanDataRoute | null {
  const value = params.get('proxy') ?? DEFAULT_DOUBAN_PROXY;
  const proxy = DOUBAN_DATA_PROXIES.find((item) => item.value === value)?.value;
  if (!proxy) return null;
  if (proxy !== 'custom') return { proxy };
  const proxyUrl = customProxyPrefix(params.get('proxyUrl') ?? '');
  return proxyUrl ? { proxy, proxyUrl } : null;
}

function cdnDomains(mode: typeof tencent.value | typeof ali.value) {
  return mode === ali.value ? [CMLIUSSSS_DOMAINS[1], CMLIUSSSS_DOMAINS[0]] : CMLIUSSSS_DOMAINS;
}

export function doubanDataUrls(host: 'movie' | 'm', path: string, route: DoubanDataRoute): string[] {
  const original = `https://${host}.douban.com${path}`;
  switch (route.proxy) {
    case 'direct': return [original];
    case 'zwei': return [`https://ciao-cors.is-an.org/${encodeURIComponent(original)}`];
    case 'custom': return [route.proxyUrl + encodeURIComponent(original)];
    case 'cmliu-unified': return [`https://img.doubanio.${CMLIUSSSS_DOMAINS[0]}${path}`];
    default: return cdnDomains(route.proxy).map((domain) => `https://${host}.douban.${domain}${path}`);
  }
}

export function doubanPosterUrls(original: string, { mode, customUrl }: ProxyPreference<DoubanImageProxy>): string[] {
  if (!original) return [];
  const match = /^(?:https?:)?\/\/img\d*\.doubanio\.com(\/.*)$/i.exec(original);
  if (!match) return [original];
  const url = original.startsWith('//') ? `https:${original}` : original;
  switch (mode) {
    case 'direct': return [url];
    case 'server': return [`/api/proxy?url=${encodeURIComponent(url)}`];
    case 'img3': return [`https://img3.doubanio.com${match[1]}`];
    case 'baidu': return [`https://image.baidu.com/search/down?url=${encodeURIComponent(url)}`];
    case 'custom': return [customUrl + encodeURIComponent(url)];
    default: return cdnDomains(mode).map((domain) => `https://img.doubanio.${domain}${match[1]}`);
  }
}
