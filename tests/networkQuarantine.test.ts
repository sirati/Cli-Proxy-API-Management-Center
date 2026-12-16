import { describe, expect, mock, test } from 'bun:test';
import { apiClient } from '@/services/api/client';
import {
  networkQuarantineApi,
  normalizeNetworkQuarantines,
  quarantineRemainingMs,
} from '@/services/api/networkQuarantine';

describe('network quarantine API', () => {
  test('normalizes valid quarantine entries and drops malformed items', () => {
    const snapshot = normalizeNetworkQuarantines(
      {
        observed_at: '2026-12-16T16:00:00Z',
        quarantines: [
          {
            network_hash: '47ba50738fd48d5f',
            until: '2026-12-16T16:30:00Z',
            remaining_ms: 1_800_000,
            reason: 'terminal_tos_violation',
            trigger_credential_hash: 'ea59ca5ef6cb0f7e',
          },
          { network_hash: '', until: '2026-12-16T16:30:00Z', remaining_ms: 1000 },
          { network_hash: 'abc', until: '', remaining_ms: 1000 },
          { network_hash: 'abc', until: '2026-12-16T16:30:00Z', remaining_ms: -5 },
          'bad',
        ],
      },
      10_000
    );

    expect(snapshot.receivedAtMs).toBe(10_000);
    expect(snapshot.quarantines).toEqual([
      {
        networkHash: '47ba50738fd48d5f',
        until: '2026-12-16T16:30:00Z',
        remainingMs: 1_800_000,
        reason: 'terminal_tos_violation',
        triggerCredentialHash: 'ea59ca5ef6cb0f7e',
      },
    ]);
  });

  test('counts down remaining time locally without going below zero', () => {
    const entry = {
      networkHash: 'net1',
      until: '2026-12-16T16:30:00Z',
      remainingMs: 60_000,
      reason: 'terminal_tos_violation',
      triggerCredentialHash: '',
    };
    expect(quarantineRemainingMs(entry, 5_000, 5_000)).toBe(60_000);
    expect(quarantineRemainingMs(entry, 5_000, 15_000)).toBe(50_000);
    expect(quarantineRemainingMs(entry, 5_000, 100_000)).toBe(0);
    expect(quarantineRemainingMs(entry, 5_000, 4_000)).toBe(60_000);
  });

  test('calls DELETE /routing/network-quarantine with and without filter', async () => {
    const originalDelete = apiClient.delete;
    const calls: string[] = [];
    apiClient.delete = mock(async (url: string) => {
      calls.push(url);
      return { status: 'ok', cleared: 1 };
    }) as typeof apiClient.delete;

    try {
      const resOne = await networkQuarantineApi.clear('47ba50738fd48d5f');
      const resAll = await networkQuarantineApi.clear();
      expect(resOne.cleared).toBe(1);
      expect(resAll.cleared).toBe(1);
      expect(calls).toEqual([
        '/routing/network-quarantine?network_hash=47ba50738fd48d5f',
        '/routing/network-quarantine',
      ]);
    } finally {
      apiClient.delete = originalDelete;
    }
  });
});
