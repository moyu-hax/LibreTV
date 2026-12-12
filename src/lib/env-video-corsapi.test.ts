import { afterEach, describe, expect, it, vi } from 'vitest';
import { getEnvVideoCorsApi } from './env-video-corsapi';

afterEach(() => vi.unstubAllEnvs());

describe('CORSAPI 环境默认配置', () => {
  it('读取 Worker 地址和 token，并归一化根地址', () => {
    vi.stubEnv('VIDEO_CORSAPI_URL', 'https://worker.example.workers.dev/');
    vi.stubEnv('VIDEO_CORSAPI_TOKEN', 'worker-token');
    expect(getEnvVideoCorsApi()).toEqual({ url: 'https://worker.example.workers.dev', key: 'worker-token' });
  });

  it('兼容旧 key 环境变量，未配置密钥时不向客户端给出 Worker 地址', () => {
    vi.stubEnv('VIDEO_CORSAPI_URL', 'https://worker.example.workers.dev');
    vi.stubEnv('VIDEO_CORSAPI_TOKEN', '');
    vi.stubEnv('VIDEO_CORSAPI_KEY', 'legacy-key');
    expect(getEnvVideoCorsApi()).toEqual({ url: 'https://worker.example.workers.dev', key: 'legacy-key' });
    vi.stubEnv('VIDEO_CORSAPI_KEY', '');
    expect(getEnvVideoCorsApi()).toEqual({ url: '', key: '' });
  });

  it('拒绝非 HTTPS、带路径或凭据的地址', () => {
    vi.stubEnv('VIDEO_CORSAPI_TOKEN', 'worker-token');
    for (const url of ['http://worker.example.workers.dev', 'https://worker.example.workers.dev/proxy', 'https://user:pass@worker.example.workers.dev']) {
      vi.stubEnv('VIDEO_CORSAPI_URL', url);
      expect(getEnvVideoCorsApi()).toEqual({ url: '', key: '' });
    }
  });
});
