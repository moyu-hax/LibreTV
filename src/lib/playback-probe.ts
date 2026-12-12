import Hls from 'hls.js';
import { createHlsLoader } from './hls-loader';
import { pickHighestLevelIndex } from './video-enhance';
import type { PlaybackRoute } from './types';

/** 只接受 HTTPS Worker 根地址；开发时允许本机 HTTP Worker。 */
export function normalizeCorsApiBase(value: string): string {
  const input = value.trim();
  if (!input || !URL.canParse(input)) return '';
  const base = new URL(input);
  const localHttp = base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if ((base.protocol !== 'https:' && !localHttp) || base.username || base.password || base.pathname !== '/' || base.search || base.hash) return '';
  return base.origin;
}

/** 直连优先；CORSAPI 与本站代理只在相应回退线路使用。 */
export function playbackUrl(url: string, route: PlaybackRoute, referer?: string, corsApiBase = ''): string {
  if (route === 'corsapi') {
    const base = normalizeCorsApiBase(corsApiBase);
    if (!base || !URL.canParse(url)) return url;
    const target = new URL(url);
    const endpoint = target.pathname.toLowerCase().endsWith('.m3u8') ? '/m3u8' : '/';
    const proxy = new URL(endpoint, base);
    proxy.searchParams.set('url', url);
    return proxy.toString();
  }
  return route === 'proxy'
    ? `/api/proxy?${referer ? `referer=${encodeURIComponent(referer)}&` : ''}url=${encodeURIComponent(url)}`
    : url;
}

/** 静音试播到首帧并推进时间；清单、HTTP 200、分辨率元数据均不算成功。 */
export async function probePlayback(
  url: string, signal: AbortSignal, adFilter: boolean, referer?: string, preferHighestQuality = true,
  corsApiUrl = '', corsApiKey = ''
) {
  let error = '当前浏览器无法播放';
  const startedAt = performance.now();
  const corsApiBase = normalizeCorsApiBase(corsApiUrl);
  const routes: PlaybackRoute[] = corsApiBase && corsApiKey.trim() ? ['direct', 'corsapi', 'proxy'] : ['direct', 'proxy'];
  for (const route of routes) {
    signal.throwIfAborted();
    const result = await new Promise<{ height?: number; error?: string }>((resolve, reject) => {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.crossOrigin = 'anonymous';
      video.setAttribute('aria-hidden', 'true');
      // 不用 display:none：部分浏览器会停止不可见媒体的解码。
      video.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none;bottom:0;left:0';
      document.body.appendChild(video);
      let hls: Hls | undefined;
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        video.removeEventListener('timeupdate', checkFrame);
        video.removeEventListener('error', onError);
        video.removeEventListener('canplay', play);
        hls?.destroy();
        video.pause();
        video.removeAttribute('src');
        video.load();
        video.remove();
      };
      const finish = (value: { height?: number; error?: string }) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };
      const abort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(signal.reason);
      };
      const checkFrame = () => {
        if (video.videoHeight > 0 && video.currentTime >= 0.1 && video.readyState >= 2) {
          finish({ height: video.videoHeight });
        }
      };
      const onError = () => finish({ error: video.error?.message || '媒体无法解码' });
      const play = () => {
        void video.play().catch((err: Error) => finish({ error: err.message }));
      };
      const timer = setTimeout(() => finish({ error: '试播超时' }), route === 'direct' ? 8000 : 12000);
      signal.addEventListener('abort', abort, { once: true });
      video.addEventListener('timeupdate', checkFrame);
      video.addEventListener('error', onError);
      video.addEventListener('canplay', play);
      let target = playbackUrl(url, route, referer, corsApiBase);
      const isMp4 = /\.mp4(?:[?#]|$)/i.test(url);
      const isNativeHls = !Hls.isSupported() && Boolean(video.canPlayType('application/vnd.apple.mpegurl'));
      if (route === 'corsapi' && corsApiKey && (isMp4 || isNativeHls)) {
        const authorizedTarget = new URL(target);
        authorizedTarget.searchParams.set('key', corsApiKey);
        target = authorizedTarget.toString();
      }
      if (isMp4) {
        video.src = target;
      } else if (Hls.isSupported()) {
        hls = new Hls({
          enableWorker: false,
          maxBufferLength: 1,
          maxMaxBufferLength: 2,
          backBufferLength: 0,
          maxBufferSize: 2 * 1024 * 1024,
          startLevel: -1,
          abrEwmaDefaultEstimate: preferHighestQuality ? 5_000_000 : 2_000_000,
          capLevelToPlayerSize: false,
          manifestLoadingMaxRetry: 0,
          levelLoadingMaxRetry: 0,
          fragLoadingMaxRetry: 0,
          xhrSetup: (xhr, requestUrl) => {
            if (route === 'corsapi' && corsApiBase && corsApiKey && requestUrl.startsWith(`${corsApiBase}/`)) {
              xhr.setRequestHeader('Authorization', `Bearer ${corsApiKey}`);
            }
          },
          loader: createHlsLoader(Hls, { blockAd: adFilter, useCache: false }),
        });
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (preferHighestQuality && hls && hls.levels.length > 1) {
            hls.currentLevel = pickHighestLevelIndex(hls.levels);
          }
        });
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) finish({ error: data.details });
        });
        hls.loadSource(target);
        hls.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = target;
      } else {
        finish({ error: '当前浏览器不支持此视频格式' });
      }
    });
    if (result.height) {
      return { playable: true, height: result.height, route, playbackUrl: url, ms: Math.round(performance.now() - startedAt) };
    }
    error = result.error || error;
  }
  return { playable: false, playbackUrl: url, error, ms: Math.round(performance.now() - startedAt) };
}
