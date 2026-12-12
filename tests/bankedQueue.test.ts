import { test, expect } from 'bun:test';
import { orderedGrants, moveGrant } from '../src/features/quota/providers/claude/bankedQueue';
import { parseAnthropicResetGrantStatus } from '../src/services/api/claudeResetGrants';

test('suggests the soonest shared grant even before the limit, excludes expired and model-only grants', () => {
  const grants = ['late', 'early', 'expired', 'model', 'unknown'].map((id, i) => ({
    id,
    resets_left: 2,
    resets_total: 2,
    clears: i === 3 ? ['seven_day_overage_included'] : ['seven_day'],
    ends_at: i === 4 ? null : new Date([3000, 2000, 1000, 1500][i]).toISOString(),
  }));
  const parsed = parseAnthropicResetGrantStatus({ eligible: true, grants })!;
  expect(orderedGrants(parsed.grants, 1000).map((g) => g.id)).toEqual(['early', 'late', 'unknown']);
  expect(moveGrant(['early', 'late', 'late'], 1, -1)).toEqual(['late', 'early', 'late']);
});
