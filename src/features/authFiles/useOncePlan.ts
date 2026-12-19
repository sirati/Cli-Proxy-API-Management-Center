/**
 * Use-once plans: ordered steps that use a credential's weekly window down to
 * a target and redeem weekly resets in between. The backend validates the same
 * rules (ValidateUseOncePlan); this module keeps the editor from building a plan
 * it would reject. React-free so tests can consume it directly.
 */

import type { AuthFileItem, UseOncePhase, UseOncePlanStep } from '@/types';

export const MAX_USE_ONCE_PLAN_STEPS = 32;

const clampTarget = (value: number) => Math.min(100, Math.max(0, value));

/** Reads a plan from the credentials API; anything malformed yields undefined. */
export function normalizeUseOncePlan(value: unknown): UseOncePlanStep[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const steps: UseOncePlanStep[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') return undefined;
    const entry = raw as Record<string, unknown>;
    const action = typeof entry.action === 'string' ? entry.action.trim().toLowerCase() : '';
    if (action === 'reset') {
      steps.push({ action: 'reset' });
    } else if (action === 'use') {
      const target = Number(entry.target ?? 0);
      if (!Number.isFinite(target)) return undefined;
      steps.push({ action: 'use', target: clampTarget(target) });
    } else {
      return undefined;
    }
  }
  return steps;
}

export function normalizeUseOncePhase(value: unknown): UseOncePhase | undefined {
  return value === 'use' || value === 'reset' || value === 'stopped' ? value : undefined;
}

export type UseOncePlanError =
  'empty' | 'too_many' | 'target_range' | 'use_after_use' | 'ends_with_reset' | 'reset_needs_zero';

/** Mirrors the backend rules; returns the first problem or null. */
export function validateUseOncePlan(steps: readonly UseOncePlanStep[]): UseOncePlanError | null {
  if (steps.length === 0) return 'empty';
  if (steps.length > MAX_USE_ONCE_PLAN_STEPS) return 'too_many';
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    const previous = i > 0 ? steps[i - 1] : undefined;
    if (step.action === 'use') {
      if (!Number.isFinite(step.target) || step.target < 0 || step.target > 100) {
        return 'target_range';
      }
      if (previous?.action === 'use') return 'use_after_use';
    } else {
      if (i === steps.length - 1) return 'ends_with_reset';
      if (previous && (previous.action !== 'use' || previous.target !== 0)) {
        return 'reset_needs_zero';
      }
    }
  }
  return null;
}

/** Appends "reset, then use down to target"; the step before the reset drains to 0%. */
export function appendResetStep(
  steps: readonly UseOncePlanStep[],
  target: number
): UseOncePlanStep[] {
  const next = steps.map((step) => ({ ...step }));
  const last = next[next.length - 1];
  if (last?.action === 'use') last.target = 0;
  next.push({ action: 'reset' }, { action: 'use', target: clampTarget(target) });
  return next;
}

/** Removes the reset at `resetIndex` together with the use step that follows it. */
export function removeResetStep(
  steps: readonly UseOncePlanStep[],
  resetIndex: number
): UseOncePlanStep[] {
  if (steps[resetIndex]?.action !== 'reset') return steps.map((step) => ({ ...step }));
  return steps.filter((_, index) => index !== resetIndex && index !== resetIndex + 1);
}

/** Changes the target of a use step; only the last use step may keep a target above 0 before a reset. */
export function setUseStepTarget(
  steps: readonly UseOncePlanStep[],
  index: number,
  target: number
): UseOncePlanStep[] {
  return steps.map((step, i) =>
    i === index && step.action === 'use'
      ? { action: 'use', target: clampTarget(target) }
      : { ...step }
  );
}

/** The plan to edit when the dialog opens: the running plan, or one step at the saved minimum. */
export function initialUseOncePlan(file: AuthFileItem): UseOncePlanStep[] {
  if (file.useOncePlan && file.useOncePlan.length > 0) {
    return file.useOncePlan.map((step) => ({ ...step }));
  }
  const target = file.useOnceTarget ?? file.minRemaining ?? 0;
  return [{ action: 'use', target: clampTarget(target) }];
}

/** Target shown on the card's use-once state: the running step, else the saved minimum. */
export function activeUseOnceTarget(file: AuthFileItem): number {
  const plan = file.useOncePlan;
  const step = plan && file.useOnceStep !== undefined ? plan[file.useOnceStep] : undefined;
  if (step?.action === 'use') return step.target;
  return file.useOnceTarget ?? file.minRemaining ?? 0;
}

export type PlanStepState = 'done' | 'current' | 'pending';

export function planStepState(file: AuthFileItem, index: number): PlanStepState {
  if (!file.useOnce || !file.useOncePlan || file.useOnceStep === undefined) return 'pending';
  if (file.useOncePhase === 'stopped') return index <= file.useOnceStep ? 'done' : 'pending';
  if (index < file.useOnceStep) return 'done';
  return index === file.useOnceStep ? 'current' : 'pending';
}

/** A single use step is sent as a plain target so older backends keep working. */
export function buildUseOnceRequestBody(
  steps: readonly UseOncePlanStep[]
): { target: number } | { plan: UseOncePlanStep[] } {
  if (steps.length === 1 && steps[0].action === 'use') return { target: steps[0].target };
  return { plan: steps.map((step) => ({ ...step })) };
}
