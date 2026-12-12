'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/client-api';
import { isQualityEntryFresh, qualityKey, summarizeQuality } from '@/lib/quality';
import { createProbeQueue, type ProbeQueue } from '@/lib/quality-probe-queue';
import { readQualities, useAppStore } from '@/lib/store';
import type { QualityEntry, SourceConfig } from '@/lib/types';

export interface QualityProbeTarget {
  sourceKey: string;
  vodId: string;
  sourceUrl?: string;
  sourceName?: string;
}

let sharedQueue: ProbeQueue | null = null;
function getSharedQueue(): ProbeQueue {
  sharedQueue ??= createProbeQueue({
    concurrency: 2,
    batchSize: 8,
    run: (items, onResult, signal) => api.qualityProbeStream(items, onResult, signal),
  });
  return sharedQueue;
}

/** 搜索阶段只补画质信息，不创建视频元素，也不阻止用户选择来源。 */
export function useQualityProbe(sources?: SourceConfig[]) {
  const [qualities, setQualities] = useState<Record<string, QualityEntry>>({});
  const [probing, setProbing] = useState<Record<string, true>>({});
  const [targets, setTargets] = useState<QualityProbeTarget[]>([]);
  const pendingRef = useRef(new Set<string>());
  const mountedRef = useRef(true);
  const qualitiesRef = useRef(qualities);
  qualitiesRef.current = qualities;

  useEffect(() => {
    mountedRef.current = true;
    const pending = pendingRef.current;
    return () => {
      mountedRef.current = false;
      if (pending.size) getSharedQueue().cancel([...pending]);
      pending.clear();
    };
  }, []);

  const prime = useCallback((items: QualityProbeTarget[]) => {
    setTargets(items);
    const cached = readQualities(items);
    setQualities((prev) => ({ ...prev, ...cached }));
  }, []);

  const probe = useCallback((items: QualityProbeTarget[], opts?: { force?: boolean }) => {
    prime(items);
    const cached = readQualities(items);
    for (const target of items) {
      const key = qualityKey(target.sourceKey, target.vodId);
      if (pendingRef.current.has(key)) continue;
      const known = cached[key] ?? qualitiesRef.current[key];
      if (!opts?.force && known && isQualityEntryFresh(known)) continue;
      const source = sources?.find((s) => s.key === target.sourceKey) ?? (target.sourceUrl
        ? { key: target.sourceKey, name: target.sourceName ?? target.sourceKey, url: target.sourceUrl }
        : undefined);
      if (!source) continue;
      pendingRef.current.add(key);
      void getSharedQueue().push([{ source, id: target.vodId }], () => {
        if (mountedRef.current) setProbing((prev) => ({ ...prev, [key]: true }));
      }).then((results) => {
        const result = results[key];
        if (!result || result.error === '探测已取消') return;
        const entry: QualityEntry = {
          height: result.height, from: 'probe', error: result.error,
          timestamp: Date.now(),
        };
        useAppStore.getState().setQuality({ [key]: entry });
        if (mountedRef.current) setQualities((prev) => ({ ...prev, [key]: entry }));
      }).finally(() => {
        pendingRef.current.delete(key);
        if (mountedRef.current) setProbing((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      });
    }
  }, [prime, sources]);

  const retry = useCallback((items: QualityProbeTarget[]) => probe(items, { force: true }), [probe]);
  const progress = useMemo(() => {
    const entries = targets.map((item) => qualities[qualityKey(item.sourceKey, item.vodId)]);
    const summary = summarizeQuality(entries.filter((entry) => entry && isQualityEntryFresh(entry)));
    return { total: targets.length, done: summary.total, known: summary.known, failed: summary.failed, best: summary.best };
  }, [targets, qualities]);

  return { qualities, probing, progress, prime, probe, probeQueued: probe, retry };
}
