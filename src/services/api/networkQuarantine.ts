import { apiClient } from './client';
import { isRecord } from '@/utils/helpers';
import { isMissingRoute } from './outageBackoff';

export interface NetworkQuarantine {
  networkHash: string;
  until: string;
  remainingMs: number;
  reason: string;
  triggerCredentialHash: string;
}

export interface NetworkQuarantineSnapshot {
  quarantines: NetworkQuarantine[];
  receivedAtMs: number;
}

const millis = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;

export function normalizeNetworkQuarantines(
  payload: unknown,
  receivedAtMs: number
): NetworkQuarantineSnapshot {
  const list = isRecord(payload) && Array.isArray(payload.quarantines) ? payload.quarantines : [];
  const quarantines: NetworkQuarantine[] = [];
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const networkHash = typeof entry.network_hash === 'string' ? entry.network_hash.trim() : '';
    const until = typeof entry.until === 'string' ? entry.until.trim() : '';
    const remainingMs = millis(entry.remaining_ms);
    const reason = typeof entry.reason === 'string' ? entry.reason.trim() : '';
    if (!networkHash || !until || remainingMs === null) continue;
    quarantines.push({
      networkHash,
      until,
      remainingMs,
      reason,
      triggerCredentialHash:
        typeof entry.trigger_credential_hash === 'string'
          ? entry.trigger_credential_hash.trim()
          : '',
    });
  }
  return { quarantines, receivedAtMs };
}

export function quarantineRemainingMs(
  entry: NetworkQuarantine,
  receivedAtMs: number,
  nowMs: number
): number {
  return Math.max(0, entry.remainingMs - Math.max(0, nowMs - receivedAtMs));
}

export { isMissingRoute };

export const networkQuarantineApi = {
  list: async (): Promise<NetworkQuarantineSnapshot> => {
    const payload = await apiClient.get<unknown>('/routing/network-quarantine');
    return normalizeNetworkQuarantines(payload, Date.now());
  },
  clear: async (networkHash?: string): Promise<{ cleared: number }> => {
    const path = networkHash
      ? `/routing/network-quarantine?network_hash=${encodeURIComponent(networkHash)}`
      : '/routing/network-quarantine';
    const payload = await apiClient.delete<unknown>(path);
    const cleared =
      isRecord(payload) && typeof payload.cleared === 'number' && Number.isFinite(payload.cleared)
        ? payload.cleared
        : 0;
    return { cleared };
  },
};
