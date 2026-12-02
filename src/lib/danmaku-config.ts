export const DEFAULT_DANMAKU_URL = 'https://dm.xcx.pp.ua';
export const DEFAULT_DANMAKU_TIMEOUT = 30;

export interface DanmakuServiceConfig {
  baseUrl: string;
  token: string;
  timeoutSeconds: number;
}

export function parsePersonalDanmakuConfig(input: unknown): DanmakuServiceConfig {
  const value = input as Partial<DanmakuServiceConfig> | null;
  const base = typeof value?.baseUrl === 'string' ? value.baseUrl.trim() : '';
  const url = URL.canParse(base) ? new URL(base) : null;
  if (url?.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('请填写 HTTPS 服务根地址，不要包含账号、查询参数或片段');
  }
  const token = typeof value?.token === 'string' ? value.token.trim() : '';
  if (!token) throw new Error('请填写个人 API Token');
  const seconds = value?.timeoutSeconds;
  if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < 1 || seconds > 60) {
    throw new Error('请求超时须为 1 至 60 之间的整数秒');
  }
  return { baseUrl: url.href.replace(/\/+$/, ''), token, timeoutSeconds: seconds };
}
