import { apiClient } from './client';
import { isRecord } from '@/utils/helpers';

/**
 * A credential and model whose held requests wait out an upstream outage. The
 * proxy sends one of them at a time; the wait between tries doubles after a
 * failure and halves after a success.
 */
export interface OutageBackoff {
  authIndex: string;
  model: string;
  intervalMs: number;
  /** Measured by the server when the snapshot was taken; 0 while a try is out. */
  nextRetryInMs: number;
  waiting: number;
  probing: boolean;
}

export interface OutageBackoffSnapshot {
  backoffs: OutageBackoff[];
  receivedAtMs: number;
}

const millis = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;

export function normalizeOutageBackoffs(
  payload: unknown,
  receivedAtMs: number
): OutageBackoffSnapshot {
  const list = isRecord(payload) && Array.isArray(payload.backoffs) ? payload.backoffs : [];
  const backoffs: OutageBackoff[] = [];
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const model = typeof entry.model === 'string' ? entry.model.trim() : '';
    const intervalMs = millis(entry.interval_ms);
    const nextRetryInMs = millis(entry.next_retry_in_ms);
    const waiting = millis(entry.waiting);
    if (!model || !intervalMs || nextRetryInMs === null || waiting === null) continue;
    backoffs.push({
      authIndex: typeof entry.auth_index === 'string' ? entry.auth_index.trim() : '',
      model,
      intervalMs,
      nextRetryInMs,
      waiting,
      probing: entry.probing === true,
    });
  }
  return { backoffs, receivedAtMs };
}

/** Time left until the next try, counted down locally from the server's figure. */
export function outageNextRetryMs(backoff: OutageBackoff, receivedAtMs: number, nowMs: number) {
  if (backoff.probing) return 0;
  return Math.max(0, backoff.nextRetryInMs - Math.max(0, nowMs - receivedAtMs));
}

export const isMissingRoute = (error: unknown): boolean =>
  isRecord(error) && (error.status === 404 || error.status === 405);

export const outageBackoffApi = {
  list: async (): Promise<OutageBackoffSnapshot> => {
    const payload = await apiClient.get<unknown>('/routing/outage-backoff');
    return normalizeOutageBackoffs(payload, Date.now());
  },
};
