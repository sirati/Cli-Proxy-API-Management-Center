import { describe, expect, test } from 'bun:test';
import { normalizeOutageBackoffs, outageNextRetryMs } from '@/services/api/outageBackoff';
import { formatBackoffClock } from '@/features/authFiles/outageBackoffClock';

describe('outage backoff snapshot', () => {
  test('keeps well-formed backoffs and drops the rest', () => {
    const snapshot = normalizeOutageBackoffs(
      {
        observed_at: '2026-11-23T16:00:00Z',
        backoffs: [
          {
            auth_index: 'abc',
            model: 'gemini-4-neon',
            interval_ms: 64_000,
            next_retry_in_ms: 12_500,
            waiting: 3,
            probing: false,
          },
          { auth_index: 'abc', model: '', interval_ms: 1000, next_retry_in_ms: 0, waiting: 0 },
          {
            auth_index: 'abc',
            model: 'gemini-3.8-flash',
            interval_ms: 0,
            next_retry_in_ms: 0,
            waiting: 1,
          },
          { auth_index: 'abc', model: 'x', interval_ms: 1000, next_retry_in_ms: -1, waiting: 1 },
          'nonsense',
        ],
      },
      1_000
    );
    expect(snapshot.receivedAtMs).toBe(1_000);
    expect(snapshot.backoffs).toEqual([
      {
        authIndex: 'abc',
        model: 'gemini-4-neon',
        intervalMs: 64_000,
        nextRetryInMs: 12_500,
        waiting: 3,
        probing: false,
      },
    ]);
  });

  test('an older proxy answering without backoffs shows none', () => {
    expect(normalizeOutageBackoffs({}, 0).backoffs).toEqual([]);
    expect(normalizeOutageBackoffs(null, 0).backoffs).toEqual([]);
  });

  test('counts down from the server figure, never below zero', () => {
    const backoff = {
      authIndex: 'a',
      model: 'm',
      intervalMs: 60_000,
      nextRetryInMs: 10_000,
      waiting: 1,
      probing: false,
    };
    expect(outageNextRetryMs(backoff, 5_000, 5_000)).toBe(10_000);
    expect(outageNextRetryMs(backoff, 5_000, 8_000)).toBe(7_000);
    expect(outageNextRetryMs(backoff, 5_000, 30_000)).toBe(0);
    // A tick before the snapshot arrived does not add time.
    expect(outageNextRetryMs(backoff, 5_000, 4_000)).toBe(10_000);
    expect(outageNextRetryMs({ ...backoff, probing: true }, 5_000, 5_000)).toBe(0);
  });

  test('formats waits as a clock', () => {
    expect(formatBackoffClock(0)).toBe('0:00');
    expect(formatBackoffClock(1_171)).toBe('0:02');
    expect(formatBackoffClock(64_000)).toBe('1:04');
    expect(formatBackoffClock(300_000)).toBe('5:00');
    expect(formatBackoffClock(3_725_000)).toBe('1:02:05');
  });
});
