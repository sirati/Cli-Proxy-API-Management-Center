import { describe, expect, test } from 'bun:test';
import { normalizeHarnesses } from '@/utils/harnesses';

describe('normalizeHarnesses', () => {
  test('keeps known fields and drops malformed entries', () => {
    const list = normalizeHarnesses({
      harnesses: [
        {
          name: 'agy',
          command: 'agy-namespace',
          path: '/run/wrappers/bin/agy-namespace',
          available: true,
          sandboxed: true,
          runnable: true,
          features: ['agy-usage-polling', 3],
        },
        { name: 'codex', command: 'codex', available: false, runnable: false, error: 'missing' },
        'junk',
      ],
    });
    expect(list).toHaveLength(2);
    expect(list[0]).toEqual({
      name: 'agy',
      command: 'agy-namespace',
      path: '/run/wrappers/bin/agy-namespace',
      available: true,
      sandboxed: true,
      runnable: true,
      features: ['agy-usage-polling'],
      error: '',
    });
    expect(list[1].sandboxed).toBeNull();
    expect(list[1].features).toEqual([]);
    expect(list[1].error).toBe('missing');
  });

  test('returns an empty list for unexpected payloads', () => {
    expect(normalizeHarnesses(null)).toEqual([]);
    expect(normalizeHarnesses({ harnesses: 'x' })).toEqual([]);
  });
});
