import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, exportConfig } from './db';
import { PERSIST_KEY } from './persist-storage';
import { saveDanmakuProfile, syncDanmakuProfile, useDanmakuProfile } from './danmaku-profile';
import { api } from './client-api';

const personal = { baseUrl: 'https://danmaku.example', token: 'test-personal-token', timeoutSeconds: 15 };
const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  useDanmakuProfile.setState({ config: null, revision: 0 });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('浏览器个人弹幕配置', () => {
  it('刷新可恢复个人配置，导出不含个人地址或 Token，恢复默认不改动其他设置', async () => {
    storage.set(PERSIST_KEY, '{"state":{"subscriptions":[]}}');
    saveDanmakuProfile(personal);
    useDanmakuProfile.setState({ config: null, revision: 0 });
    const stop = syncDanmakuProfile();
    expect(useDanmakuProfile.getState().config).toEqual(personal);
    vi.spyOn(db.history, 'toArray').mockResolvedValue([]);
    const exported = await exportConfig();
    expect(JSON.parse(exported).data[PERSIST_KEY]).toBe(storage.get(PERSIST_KEY));
    expect(exported).not.toContain(personal.token);
    expect(exported).not.toContain(personal.baseUrl);
    saveDanmakuProfile(null);
    expect([...storage.keys()]).toEqual([PERSIST_KEY]);
    expect(useDanmakuProfile.getState().config).toBeNull();
    stop();
  });

  it('配置导出会移除点播 CORSAPI Worker 密钥', async () => {
    storage.set(PERSIST_KEY, JSON.stringify({ state: { videoCorsApiKey: 'private-worker-secret', subscriptions: [] }, version: 14 }));
    vi.spyOn(db.history, 'toArray').mockResolvedValue([]);

    const exported = await exportConfig();

    expect(exported).not.toContain('private-worker-secret');
    expect(JSON.parse(exported).data[PERSIST_KEY]).toBe(JSON.stringify({ state: { subscriptions: [] }, version: 14 }));
  });

  it('同站更换 Token、切换服务和恢复默认都获得新的查询范围', () => {
    const revisions = new Set<number>([useDanmakuProfile.getState().revision]);
    for (const config of [personal, { ...personal, token: 'different' }, { ...personal, baseUrl: 'https://second.example' }, null]) {
      saveDanmakuProfile(config);
      revisions.add(useDanmakuProfile.getState().revision);
    }
    expect(revisions.size).toBe(5);
  });

  it('已打开的播放页接收其他标签页的配置变更', () => {
    const stop = syncDanmakuProfile();
    saveDanmakuProfile(personal);
    const key = [...storage.keys()][0];
    storage.delete(key);
    window.dispatchEvent(Object.assign(new Event('storage'), { key }));
    expect(useDanmakuProfile.getState().config).toBeNull();
    stop();
  });

  it.each([null, personal])('自动匹配、搜索、列集和所选弹幕使用同一配置', async (config) => {
    const upstream = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ comments: [] }));
    vi.stubGlobal('fetch', upstream);
    const signal = new AbortController().signal;
    await api.danmaku('电影', '', 1, config, signal);
    await api.danmakuWorks('电影', config, signal);
    await api.danmakuEpisodes(33, config, signal);
    await api.danmaku('电影', '', 1, config, signal, { workId: 33, episodeId: 9, title: '电影', episode: '1' });
    expect(upstream.mock.calls.map(([url]) => new URL(String(url), 'https://libre.example').searchParams.get('action'))).toEqual([null, 'search', 'episodes', 'comments']);
    for (const [url, init] of upstream.mock.calls) {
      expect(String(url)).not.toContain(personal.token);
      expect(init?.method ?? 'GET').toBe(config ? 'POST' : 'GET');
      expect(init?.body).toBe(config ? JSON.stringify(config) : undefined);
    }
  });
});
