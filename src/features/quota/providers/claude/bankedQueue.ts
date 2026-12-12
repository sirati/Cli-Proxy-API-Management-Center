import type { AnthropicResetGrant } from '@/services/api/claudeResetGrants';

export interface ResetPlan {
  grants: string[];
  revision: string;
  state: 'off' | 'armed' | 'waiting' | 'used' | 'expired' | 'unknown' | 'declined';
  until?: string;
}

export function orderedGrants(grants: readonly AnthropicResetGrant[], now: number) {
  return grants
    .filter(
      (g) =>
        g.resetsLeft > 0 &&
        !g.paused &&
        (!g.endsAt || Date.parse(g.endsAt) > now) &&
        (g.clears.includes('five_hour') || g.clears.includes('seven_day'))
    )
    .sort(
      (a, b) =>
        (a.endsAt ? Date.parse(a.endsAt) : Infinity) -
          (b.endsAt ? Date.parse(b.endsAt) : Infinity) || a.id.localeCompare(b.id)
    );
}

export function moveGrant(queue: string[], index: number, delta: number) {
  const next = queue.slice();
  const target = index + delta;
  if (index >= 0 && index < queue.length && target >= 0 && target < queue.length) {
    [next[index], next[target]] = [next[target], next[index]];
  }
  return next;
}
