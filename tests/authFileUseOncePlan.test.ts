import { describe, expect, spyOn, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n';
import { AuthFileActionsMenu } from '@/features/authFiles/components/AuthFileActionsMenu';
import { UseOncePlanEditor } from '@/features/authFiles/components/UseOncePlanModal';
import { UseOnceButtons } from '@/features/authFiles/components/UseOnceButtons';
import { CodexCreditGateChip } from '@/features/quota/providers/codex/CodexCreditGateChip';
import { resolveCodexCreditGateState } from '@/features/quota/providers/codex/creditGate';
import {
  activeUseOnceTarget,
  appendResetStep,
  initialUseOncePlan,
  normalizeUseOncePlan,
  removeResetStep,
  setUseStepTarget,
  buildUseOnceRequestBody,
  planStepState,
  validateUseOncePlan,
} from '@/features/authFiles/useOncePlan';
import { authFilesApi, normalizeAuthFilesResponse } from '@/services/api/authFiles';
import { apiClient } from '@/services/api/client';
import type { AuthFileItem, UseOncePlanStep } from '@/types';

const enI18n = i18n.cloneInstance({ lng: 'en' });
const render = (element: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(createElement(I18nextProvider, { i18n: enI18n }, element));
const noop = () => {};
const drain = (target: number): UseOncePlanStep => ({ action: 'use', target });
const reset: UseOncePlanStep = { action: 'reset' };

describe('use-once plan logic', () => {
  test('builds use, reset, use with the step before a reset drained to 0%', () => {
    const plan = appendResetStep([drain(25)], 10);
    expect(plan).toEqual([drain(0), reset, drain(10)]);
    expect(validateUseOncePlan(plan)).toBeNull();
    const twice = appendResetStep(plan, 5);
    expect(twice).toEqual([drain(0), reset, drain(0), reset, drain(5)]);
    expect(removeResetStep(twice, 1)).toEqual([drain(0), reset, drain(5)]);
  });

  test('mirrors the backend rules', () => {
    expect(validateUseOncePlan([])).toBe('empty');
    expect(validateUseOncePlan([drain(10), reset, drain(0)])).toBe('reset_needs_zero');
    expect(validateUseOncePlan([drain(0), reset])).toBe('ends_with_reset');
    expect(validateUseOncePlan([drain(0), drain(5)])).toBe('use_after_use');
    expect(validateUseOncePlan([drain(101)])).toBe('target_range');
    expect(validateUseOncePlan(setUseStepTarget([drain(0), reset, drain(0)], 2, 40))).toBeNull();
  });

  test('sends one use step as a plain target and plans as a step list', () => {
    expect(buildUseOnceRequestBody([drain(20)])).toEqual({ target: 20 });
    expect(buildUseOnceRequestBody([drain(0), reset, drain(10)])).toEqual({
      plan: [drain(0), reset, drain(10)],
    });
  });

  test('normalizes plan fields from the credentials API', () => {
    const file = normalizeAuthFilesResponse({
      files: [
        {
          name: 'codex.json',
          type: 'codex',
          use_once: true,
          use_once_target: 10,
          use_once_plan: [
            { action: 'use', target: 0 },
            { action: 'reset' },
            { action: 'use', target: 10 },
          ],
          use_once_step: 2,
          use_once_phase: 'use',
          allow_credit_usage: false,
          credit_gate_held: true,
        },
      ],
    }).files[0];
    expect(file.useOncePlan).toEqual([drain(0), reset, drain(10)]);
    expect(file.useOnceStep).toBe(2);
    expect(file.useOncePhase).toBe('use');
    expect(file.allowCreditUsage).toBe(false);
    expect(file.creditGateHeld).toBe(true);
    expect(activeUseOnceTarget(file)).toBe(10);
    expect(planStepState(file, 0)).toBe('done');
    expect(planStepState(file, 2)).toBe('current');
    expect(normalizeUseOncePlan([{ action: 'spend' }])).toBeUndefined();
    const older = normalizeAuthFilesResponse({ files: [{ name: 'old.json' }] }).files[0];
    expect(older.allowCreditUsage).toBeUndefined();
    expect(initialUseOncePlan({ name: 'x', minRemaining: 25 })).toEqual([drain(25)]);
  });

  test('posts plans, cancels and sets credit usage on the v8 endpoints', async () => {
    const post = spyOn(apiClient, 'post').mockResolvedValue({ status: 'ok', disabled: false });
    const del = spyOn(apiClient, 'delete').mockResolvedValue({ status: 'ok' });
    const put = spyOn(apiClient, 'put').mockResolvedValue({ status: 'ok' });
    try {
      await authFilesApi.startUseOnce('c.json', undefined, 'i1', [drain(0), reset, drain(10)]);
      expect(post).toHaveBeenCalledWith('/credentials/use-once', {
        name: 'c.json',
        plan: [drain(0), reset, drain(10)],
        auth_index: 'i1',
      });
      await authFilesApi.cancelUseOnce('c.json', 'i1');
      expect(del).toHaveBeenCalledWith('/credentials/use-once', {
        data: { name: 'c.json', auth_index: 'i1' },
      });
      await authFilesApi.setCreditUsage('c.json', true, 'i1');
      expect(put).toHaveBeenCalledWith('/credentials/credit-usage', {
        name: 'c.json',
        allow: true,
        auth_index: 'i1',
      });
    } finally {
      post.mockRestore();
      del.mockRestore();
      put.mockRestore();
    }
  });
});

describe('auth-file card menu and use-once dialog', () => {
  test('menu button is a closed kebab with an accessible name', () => {
    const html = render(
      createElement(AuthFileActionsMenu, {
        name: 'codex.json',
        disabled: false,
        showUseOnce: true,
        showModels: true,
        showDownload: true,
        showDelete: true,
        deleting: false,
        allowCreditUsage: false,
        onUseOnce: noop,
        onShowModels: noop,
        onDownload: noop,
        onDelete: noop,
        onToggleCreditUsage: noop,
      })
    );
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('More actions for &quot;codex.json&quot;');
    expect(html).not.toContain('role="menu"');
  });

  test('editor shows the running plan with step progress', async () => {
    await enI18n.changeLanguage('en');
    const file: AuthFileItem = {
      name: 'codex.json',
      useOnce: true,
      useOncePlan: [drain(0), reset, drain(10)],
      useOnceStep: 1,
      useOncePhase: 'reset',
    };
    const html = render(
      createElement(UseOncePlanEditor, {
        file,
        steps: [drain(0), reset, drain(10)],
        busy: false,
        onChange: noop,
      })
    );
    expect(html).toContain('Running step 2 of 3');
    expect(html).toContain('Waiting for weekly reset');
    expect(html.match(/data-step-action="use"/g)).toHaveLength(2);
    expect(html.match(/data-step-action="reset"/g)).toHaveLength(1);
    expect(html).toContain('Redeem a weekly reset');
    expect(html).toContain('value="10"');
    // The use step before a reset is fixed at 0%.
    expect(html).toMatch(/disabled="" value="0"/);
    expect(html).toContain('>Done<');
    expect(html).toContain('>Current<');
    expect(html).toContain('>Pending<');
    expect(html).toContain('Add weekly reset');
  });

  test('editor hides progress for a draft that differs from the running plan', () => {
    const html = render(
      createElement(UseOncePlanEditor, {
        file: { name: 'c.json', useOnce: true, useOncePlan: [drain(5)], useOnceStep: 0 },
        steps: [drain(0), reset, drain(10)],
        busy: false,
        onChange: noop,
      })
    );
    expect(html).not.toContain('>Current<');
  });

  test('card state shows the reset wait instead of the enable switch', async () => {
    await enI18n.changeLanguage('en');
    const html = render(
      createElement(UseOnceButtons, {
        minRemaining: 0,
        routingStopped: true,
        disabled: false,
        phase: 'reset',
        onStart: noop,
      })
    );
    expect(html).toContain('Waiting for weekly reset');
    expect(html).not.toContain('role="switch"');
    expect(html).not.toContain('<button');
  });
});

describe('codex credit gate chip', () => {
  const classes = new Proxy({} as Record<string, string>, { get: (_, key) => String(key) });

  test('states follow the proxy fields', () => {
    expect(resolveCodexCreditGateState({ name: 'a' })).toBeNull();
    expect(resolveCodexCreditGateState({ name: 'a', allowCreditUsage: true })).toBe('allowed');
    expect(resolveCodexCreditGateState({ name: 'a', allowCreditUsage: false })).toBe('blocked');
    expect(
      resolveCodexCreditGateState({ name: 'a', allowCreditUsage: false, creditGateHeld: true })
    ).toBe('held');
  });

  test('renders next to the credit balance', () => {
    const html = render(
      createElement(CodexCreditGateChip, {
        file: { name: 'a', allowCreditUsage: false },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        classes: classes as any,
      })
    );
    expect(html).toContain('Credit use');
    expect(html).toContain('Blocked by proxy');
    expect(html).toContain('data-credit-gate="blocked"');
  });
});
