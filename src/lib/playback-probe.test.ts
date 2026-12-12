import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ instances: [] as Array<{
  url: string;
  listeners: Map<string, (...args: unknown[]) => void>;
  destroy: ReturnType<typeof vi.fn>;
  config?: { xhrSetup?: (xhr: { setRequestHeader: (name: string, value: string) => void }, url: string) => void };
}> }));

vi.mock('hls.js', () => ({ default: class {
  static Events = { ERROR: 'error', MANIFEST_PARSED: 'manifest' };
  static DefaultConfig = { loader: class {} };
  static isSupported = () => true;
  url = '';
  listeners = new Map<string, (...args: unknown[]) => void>();
  destroy = vi.fn();
  config?: { xhrSetup?: (xhr: { setRequestHeader: (name: string, value: string) => void }, url: string) => void };
  constructor(config?: typeof this.config) { this.config = config; mocks.instances.push(this); }
  on(event: string, listener: (...args: unknown[]) => void) { this.listeners.set(event, listener); }
  loadSource(url: string) { this.url = url; }
  attachMedia() {}
} }));
vi.mock('./video-cache', () => ({}));

import { normalizeCorsApiBase, playbackUrl, probePlayback } from './playback-probe';

class ProbeVideo extends EventTarget {
  muted = false;
  playsInline = false;
  preload = '';
  crossOrigin = '';
  style = { cssText: '' };
  videoHeight = 0;
  currentTime = 0;
  readyState = 0;
  play = vi.fn(async () => {});
  src = '';
  pause = vi.fn();
  load = vi.fn();
  remove = vi.fn();
  setAttribute() {}
  removeAttribute() {}
}
let videos: ProbeVideo[];

beforeEach(() => {
  vi.useFakeTimers();
  videos = [];
  mocks.instances.length = 0;
  vi.stubGlobal('document', {
    createElement: () => { const video = new ProbeVideo(); videos.push(video); return video; },
    body: { appendChild: vi.fn() },
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const decodeFrame = (video: ProbeVideo) => {
  video.videoHeight = 1080;
  video.currentTime = 0.25;
  video.readyState = 2;
  video.dispatchEvent(new Event('timeupdate'));
};

describe('浏览器试播', () => {
  it('只接受 Worker 根地址，并使用 CORSAPI 的 HLS 专用端点', () => {
    const worker = 'https://worker.example/';
    const m3u8 = 'https://cdn.test/a.m3u8?token=1';
    const mp4 = 'https://cdn.test/a.mp4';
    expect(normalizeCorsApiBase(' https://worker.example/ ')).toBe('https://worker.example');
    expect(normalizeCorsApiBase('http://worker.example')).toBe('');
    expect(playbackUrl(m3u8, 'corsapi', undefined, worker)).toBe(`https://worker.example/m3u8?url=${encodeURIComponent(m3u8)}`);
    expect(playbackUrl(mp4, 'corsapi', undefined, worker)).toBe(`https://worker.example/?url=${encodeURIComponent(mp4)}`);
  });

  it('只拿到清单和分辨率不算可播；解码后直连成功时不请求代理', async () => {
    const done = vi.fn();
    const pending = probePlayback('https://cdn.test/a.m3u8', new AbortController().signal, false);
    void pending.then(done);
    videos[0].videoHeight = 1080;
    videos[0].dispatchEvent(new Event('loadedmetadata'));
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    decodeFrame(videos[0]);
    await expect(pending).resolves.toMatchObject({ playable: true, height: 1080, route: 'direct' });
    expect(mocks.instances.map((hls) => hls.url)).toEqual(['https://cdn.test/a.m3u8']);
    expect(mocks.instances[0].destroy).toHaveBeenCalled();
    expect(videos[0].remove).toHaveBeenCalled();
  });

  it('直连分片或解码失败后才尝试代理，并保留源站 Referer', async () => {
    const pending = probePlayback('https://cdn.test/a.m3u8?token=1', new AbortController().signal, true, 'https://cms.test/');
    mocks.instances[0].listeners.get('error')?.('error', { fatal: true, details: 'fragLoadError' });
    await Promise.resolve();
    expect(mocks.instances[1].url).toBe(playbackUrl('https://cdn.test/a.m3u8?token=1', 'proxy', 'https://cms.test/'));
    decodeFrame(videos[1]);
    await expect(pending).resolves.toMatchObject({ playable: true, route: 'proxy' });
  });

  it('配置 CORSAPI 时按直连 → CORSAPI → 本站代理测试，并返回实际可播线路', async () => {
    const pending = probePlayback('https://cdn.test/a.m3u8', new AbortController().signal, true, undefined, true, 'https://worker.example', 'secret');
    mocks.instances[0].listeners.get('error')?.('error', { fatal: true, details: 'manifestLoadError' });
    await Promise.resolve();
    expect(mocks.instances[1].url).toBe(playbackUrl('https://cdn.test/a.m3u8', 'corsapi', undefined, 'https://worker.example'));
    const xhr = { setRequestHeader: vi.fn() };
    mocks.instances[1].config?.xhrSetup?.(xhr, mocks.instances[1].url);
    expect(xhr.setRequestHeader).toHaveBeenCalledWith('Authorization', 'Bearer secret');
    decodeFrame(videos[1]);
    await expect(pending).resolves.toMatchObject({ playable: true, route: 'corsapi' });
  });

  it('原生媒体元素播放 MP4 时将密钥放在 Worker 请求参数中', async () => {
    const controller = new AbortController();
    const pending = probePlayback('https://cdn.test/a.mp4', controller.signal, false, undefined, true, 'https://worker.example', 'secret');
    videos[0].dispatchEvent(new Event('error'));
    await Promise.resolve();

    expect(videos[1].src).toContain('https://worker.example/?url=');
    expect(videos[1].src).toContain('key=secret');
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('CORSAPI 测试失败后回退本站代理', async () => {
    const pending = probePlayback('https://cdn.test/a.m3u8', new AbortController().signal, true, undefined, true, 'https://worker.example', 'secret');
    mocks.instances[0].listeners.get('error')?.('error', { fatal: true, details: 'manifestLoadError' });
    await Promise.resolve();
    mocks.instances[1].listeners.get('error')?.('error', { fatal: true, details: 'manifestLoadError' });
    await Promise.resolve();
    expect(mocks.instances[2].url).toBe(playbackUrl('https://cdn.test/a.m3u8', 'proxy'));
    decodeFrame(videos[2]);
    await expect(pending).resolves.toMatchObject({ playable: true, route: 'proxy' });
  });

  it('两条线路都不能解码时返回不可播', async () => {
    const pending = probePlayback('https://cdn.test/a.m3u8', new AbortController().signal, false);
    mocks.instances[0].listeners.get('error')?.('error', { fatal: true, details: 'manifestIncompatibleCodecsError' });
    await Promise.resolve();
    mocks.instances[1].listeners.get('error')?.('error', { fatal: true, details: 'manifestIncompatibleCodecsError' });
    await expect(pending).resolves.toMatchObject({ playable: false, error: 'manifestIncompatibleCodecsError' });
  });

  it('取消试播释放媒体资源，且不继续开启代理', async () => {
    const controller = new AbortController();
    const pending = probePlayback('https://cdn.test/a.m3u8', controller.signal, false);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(mocks.instances).toHaveLength(1);
    expect(videos[0].remove).toHaveBeenCalled();
  });
});
