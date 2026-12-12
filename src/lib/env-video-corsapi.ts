export interface EnvVideoCorsApi {
  url: string;
  key: string;
}

/** Deployment defaults for the browser-side VOD CORSAPI route. */
export function getEnvVideoCorsApi(): EnvVideoCorsApi {
  const key = process.env.VIDEO_CORSAPI_TOKEN?.trim() || process.env.VIDEO_CORSAPI_KEY?.trim() || '';
  const value = process.env.VIDEO_CORSAPI_URL?.trim() ?? '';
  if (!value || !key || !URL.canParse(value)) return { url: '', key: '' };

  const url = new URL(value);
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !localHttp) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    return { url: '', key: '' };
  }
  return { url: url.origin, key };
}
