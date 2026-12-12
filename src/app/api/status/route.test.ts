import { afterEach, expect, it, vi } from 'vitest';
import { POST as login } from '../auth/route';
import { GET as status } from './route';

afterEach(() => vi.unstubAllEnvs());

it('预置订阅只在用 PASSWORD 登录后返回，弹幕 Token 不下发', async () => {
  const url = 'https://example.com/sources.json';
  const password = 'viewer-fixture';
  vi.stubEnv('PASSWORD', password);
  vi.stubEnv('DEFAULT_SUBSCRIPTIONS', JSON.stringify([url]));
  vi.stubEnv('DANMU_API_TOKEN', 'danmaku-fixture');
  vi.stubEnv('VIDEO_CORSAPI_URL', 'https://vod-worker.example.workers.dev');
  vi.stubEnv('VIDEO_CORSAPI_KEY', 'corsapi-fixture');

  const endpoint = 'https://app.test/api/status';
  const anonymous = await status(new Request(endpoint));
  const anonymousData = await anonymous.json();
  expect(anonymousData).toMatchObject({ passwordRequired: true, verified: false, defaultSubscriptions: [] });
  expect(JSON.stringify(anonymousData)).not.toContain('corsapi-fixture');

  const session = await login(new Request('https://app.test/api/auth', { method: 'POST', body: JSON.stringify({ password }) }));
  expect(session.status).toBe(200);
  const cookie = session.headers.get('set-cookie')!.split(';')[0];
  const response = await status(new Request(endpoint, { headers: { cookie } }));
  expect(response.headers.get('cache-control')).toContain('no-store');
  const data = await response.json();
  expect(data).toMatchObject({
    verified: true,
    defaultSubscriptions: [{ url }],
    defaultVideoCorsApiUrl: 'https://vod-worker.example.workers.dev',
    defaultVideoCorsApiKey: 'corsapi-fixture',
  });
  expect(JSON.stringify(data)).not.toContain('danmaku-fixture');
});
