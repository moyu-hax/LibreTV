const metrics = ['site_pv', 'site_uv'] as const;
export type VisitCounts = Record<(typeof metrics)[number], number>;

/** 使用 /js 相同的计数协议，但不把搜索词、片源地址等查询参数交给统计服务。 */
export async function recordPageView(): Promise<VisitCounts | null> {
  const { origin, pathname } = window.location;
  const identity = window.localStorage.getItem('bsz-id');
  const response = await fetch('https://busz.zone.id/api', {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'origin',
    headers: {
      'x-bsz-referer': origin + pathname,
      ...(identity ? { Authorization: `Bearer ${identity}` } : {}),
    },
  });
  if (!response.ok) return null;

  const { success, data } = (await response.json()) as { success: boolean; data?: VisitCounts };
  if (success !== true || !data || !metrics.every((k) => Number.isSafeInteger(data[k]) && data[k] >= 0)) {
    return null;
  }
  const nextIdentity = response.headers.get('Set-Bsz-Identity');
  if (nextIdentity) window.localStorage.setItem('bsz-id', nextIdentity);
  return { site_pv: data.site_pv, site_uv: data.site_uv };
}
