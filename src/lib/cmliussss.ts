// LunaTV 的两条内置线路，默认顺序为腾讯云、阿里云。
export const CMLIUSSSS_DOMAINS = ['cmliussss.net', 'cmliussss.com'] as const;

export function cdnPosterUrls(url: string): string[] {
  const match = /^(?:https?:)?\/\/(?:img\d*\.doubanio\.com|lain\.bgm\.tv|img\.doubanio\.cmliussss\.(?:net|com))(\/.*)$/i.exec(url);
  return match ? CMLIUSSSS_DOMAINS.map((domain) => `https://img.doubanio.${domain}${match[1]}`) : [url];
}
