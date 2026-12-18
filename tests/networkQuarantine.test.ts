import { describe, expect, mock, test } from 'bun:test';
import { apiClient } from '@/services/api/client';
import { normalizeAuthFilesResponse } from '@/services/api/authFiles';
import { cooldownReasonKey } from '@/features/authFiles/cooldowns';
import { statusBarDataFromRecentRequests } from '@/utils/recentRequests';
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

  test('normalizes trusted Google validation_url on credentials and rejects untrusted links', () => {
    const normalized = normalizeAuthFilesResponse({
      files: [
        {
          name: 'antigravity-user.json',
          provider: 'antigravity',
          disabled: true,
          status_message: 'validation_required',
          terminal_reason: 'validation_required',
          validation_url:
            'https://accounts.google.com/v3/signin/continue?plt=abc&continue=https://developers.google.com/gemini-code-assist/auth/auth_success_gemini',
          validation_url_text: 'Verify your account',
        },
        {
          name: 'antigravity-untrusted.json',
          provider: 'antigravity',
          disabled: true,
          terminal_reason: 'validation_required',
          validation_url: 'https://evil.example.com/phish',
        },
      ],
    });

    const trusted = normalized.files.find((f) => f.name === 'antigravity-user.json');
    const untrusted = normalized.files.find((f) => f.name === 'antigravity-untrusted.json');

    expect(trusted?.terminalReason).toBe('validation_required');
    expect(trusted?.validationUrl).toBe(
      'https://accounts.google.com/v3/signin/continue?plt=abc&continue=https://developers.google.com/gemini-code-assist/auth/auth_success_gemini'
    );
    expect(trusted?.validationUrlText).toBe('Verify your account');

    expect(untrusted?.terminalReason).toBe('validation_required');
    expect(untrusted?.validationUrl).toBeUndefined();
  });

  test('normalizes separate control-plane and proxy-rejected metrics without skewing success rate', () => {
    const normalized = normalizeAuthFilesResponse({
      files: [
        {
          name: 'antigravity-metrics.json',
          provider: 'antigravity',
          success: 2,
          failed: 0,
          control_plane_success: 45,
          control_plane_failed: 1,
          proxy_rejected: 7,
          recent_requests: [
            { success: 2, failed: 0, control_plane: 45, proxy_rejected: 7 },
          ],
        },
      ],
    });
    const entry = normalized.files[0];
    expect(entry.successCount).toBe(2);
    expect(entry.failureCount).toBe(0);
    expect(entry.controlPlaneSuccessCount).toBe(45);
    expect(entry.controlPlaneFailureCount).toBe(1);
    expect(entry.proxyRejectedCount).toBe(7);

    const bar = statusBarDataFromRecentRequests(entry.recentRequests ?? []);
    expect(bar.totalSuccess).toBe(2);
    expect(bar.totalFailure).toBe(0);
    expect(bar.totalControlPlane).toBe(45);
    expect(bar.totalProxyRejected).toBe(7);
    expect(bar.successRate).toBe(100);
    expect(cooldownReasonKey('validation_required')).toBe(
      'auth_files.cooldown_reason_validation_required'
    );
  });
});
