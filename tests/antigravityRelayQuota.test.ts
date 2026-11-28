/**
 * Antigravity quota comes from the proxy's record of what the official client
 * fetched (GET /antigravity/quota), never from Google. The endpoint is mocked:
 * no proxy serves it yet.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '@/i18n';
import { apiCallApi } from '@/services/api/apiCall';
import { apiClient } from '@/services/api/client';
import {
  findAntigravityRelayCredential,
  formatAntigravityCredits,
  normalizeAntigravityRelayQuota,
} from '@/services/api/antigravityQuota';
import { AntigravityQuotaBody } from '@/features/quota/providers/antigravity/AntigravityQuotaBody';
import {
  ANTIGRAVITY_CONFIG,
  toAntigravityQuotaData,
} from '@/features/quota/providers/antigravity/data';
import { resolveAntigravityTierPlan } from '@/features/quota/providers/antigravity/labels';
import { formatQueriedAtTime } from '@/features/quota/providers/antigravity/queriedAt';
import { QUOTA_CLASS_KEYS, bindQuotaClasses } from '@/features/quota/types';
import type { AntigravityQuotaState, AuthFileItem } from '@/types';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '@/utils/time/durations';

const classes = bindQuotaClasses(
  Object.fromEntries(QUOTA_CLASS_KEYS.map((key) => [key, key])),
  'test-host'
);

const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
// Built from local fields, so it reads 14:32 in whatever zone the tests run in.
const queriedAt = new Date(2026, 10, 28, 14, 32, 45).toISOString();
const amount = (value: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);

const payload = {
  credentials: [
    {
      auth_index: 'ag-1',
      auth_name: 'antigravity-a.json',
      email: 'a@example.com',
      models: {
        queried_at: queriedAt,
        items: [
          {
            model: 'gemini-3-pro',
            display_name: 'Gemini 3 Pro',
            remaining_fraction: 0.8,
            reset_time: iso(now + 3 * HOUR_MS + 10 * MINUTE_MS),
          },
          {
            model: 'claude-sonnet-4-6',
            display_name: null,
            remaining_fraction: null,
            reset_time: iso(now + 2 * HOUR_MS),
          },
          {
            model: 'tab-flash-lite',
            display_name: null,
            remaining_fraction: null,
            reset_time: null,
          },
          { model: '', display_name: 'nameless', remaining_fraction: 1, reset_time: null },
        ],
      },
      summary: {
        queried_at: queriedAt,
        groups: [
          {
            display_name: 'Gemini Models',
            description: 'Models within this group: Gemini 3 Pro',
            buckets: [
              {
                bucket_id: 'gemini-weekly',
                display_name: 'Weekly Limit Remaining',
                window: 'weekly',
                remaining_fraction: 0.42,
                remaining_amount: null,
                reset_time: iso(now + 2 * DAY_MS),
                disabled: false,
              },
              {
                bucket_id: 'gemini-5h',
                display_name: 'Five Hour Limit Remaining',
                window: '5h',
                remaining_fraction: 1,
                remaining_amount: null,
                reset_time: null,
                disabled: true,
              },
            ],
          },
        ],
      },
      credits: {
        queried_at: queriedAt,
        tier: 'g1-ultra-tier',
        available_credits: [{ creditType: 'GOOGLE_ONE_AI', creditAmount: '25000' }],
      },
    },
    {
      auth_index: 'ag-2',
      auth_name: 'antigravity-b.json',
      email: 'b@example.com',
      models: { queried_at: null, items: [] },
      summary: { queried_at: null, groups: [] },
      credits: { queried_at: null, tier: null, available_credits: null },
    },
  ],
};

const file = (name: string, authIndex?: string): AuthFileItem =>
  ({ name, type: 'antigravity', ...(authIndex && { auth_index: authIndex }) }) as AuthFileItem;

const render = (quota: AntigravityQuotaState) =>
  renderToStaticMarkup(createElement(AntigravityQuotaBody, { quota, classes }));

const successState = (index: number | null): AntigravityQuotaState =>
  ANTIGRAVITY_CONFIG.buildSuccessState(
    toAntigravityQuotaData(index === null ? null : normalizeAntigravityRelayQuota(payload)[index])
  );

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

describe('queried-at time', () => {
  test('shows hours and minutes only, in local time', () => {
    expect(formatQueriedAtTime(queriedAt, 'en-GB')).toBe('14:32');
    expect(formatQueriedAtTime(queriedAt, 'de-DE')).toBe('14:32');
  });

  test('uses the browser locale by default and carries no date', () => {
    const text = formatQueriedAtTime(queriedAt);
    expect(text).toBe(
      new Date(queriedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    );
    expect(text).not.toMatch(/2026|28/);
    expect(text).not.toContain(':45');
  });

  test('has no time for a part the proxy never saw', () => {
    expect(formatQueriedAtTime(null)).toBeNull();
    expect(formatQueriedAtTime('')).toBeNull();
    expect(formatQueriedAtTime('not a time')).toBeNull();
  });
});

describe('relay quota response', () => {
  test('maps each part of a credential', () => {
    const [first, second] = normalizeAntigravityRelayQuota(payload);
    expect(first.authIndex).toBe('ag-1');
    expect(first.authName).toBe('antigravity-a.json');
    expect(first.email).toBe('a@example.com');

    expect(first.models.queriedAt).toBe(queriedAt);
    expect(first.models.items.map((item) => [item.model, item.remainingFraction])).toEqual([
      ['gemini-3-pro', 0.8],
      // Google leaves out a zero fraction: a reset time alone means spent.
      ['claude-sonnet-4-6', 0],
      ['tab-flash-lite', null],
    ]);
    expect(first.models.items[0].resetAtMs).toBe(
      Date.parse(iso(now + 3 * HOUR_MS + 10 * MINUTE_MS))
    );

    expect(first.summary.queriedAt).toBe(queriedAt);
    expect(first.summary.groups).toHaveLength(1);
    expect(
      first.summary.groups[0].buckets.map((bucket) => [
        bucket.id,
        bucket.remainingFraction,
        bucket.disabled ?? false,
      ])
    ).toEqual([
      ['gemini-5h', 1, true],
      ['gemini-weekly', 0.42, false],
    ]);

    expect(first.credits).toEqual({
      queriedAt,
      tier: 'g1-ultra-tier',
      availableCredits: amount(25000),
    });

    expect(second.summary).toEqual({ queriedAt: null, groups: [] });
    expect(second.models).toEqual({ queriedAt: null, items: [] });
    expect(second.credits).toEqual({ queriedAt: null, tier: null, availableCredits: null });
  });

  test('a malformed or empty answer has no credentials', () => {
    expect(normalizeAntigravityRelayQuota(null)).toEqual([]);
    expect(normalizeAntigravityRelayQuota({})).toEqual([]);
    expect(normalizeAntigravityRelayQuota({ credentials: 'nope' })).toEqual([]);
    expect(normalizeAntigravityRelayQuota({ credentials: [] })).toEqual([]);
  });

  test('formats credit balances in the shapes the proxy may pass through', () => {
    expect(formatAntigravityCredits(1234.5)).toBe(amount(1234.5));
    expect(formatAntigravityCredits('500')).toBe(amount(500));
    expect(formatAntigravityCredits({ creditAmount: '7' })).toBe(amount(7));
    expect(
      formatAntigravityCredits([
        { creditType: 'GOOGLE_ONE_AI', creditAmount: '10' },
        { creditType: 'PROMO', creditAmount: 2 },
      ])
    ).toBe(`GOOGLE_ONE_AI: ${amount(10)}, PROMO: ${amount(2)}`);
    expect(formatAntigravityCredits(null)).toBeNull();
    expect(formatAntigravityCredits([])).toBeNull();
  });

  test('maps known tiers to plans', () => {
    expect(resolveAntigravityTierPlan('g1-ultra-tier')).toBe('ultra');
    expect(resolveAntigravityTierPlan('G1-Pro-Tier')).toBe('pro');
    expect(resolveAntigravityTierPlan('free-tier')).toBe('free');
    expect(resolveAntigravityTierPlan('enterprise')).toBeNull();
    expect(resolveAntigravityTierPlan(null)).toBeNull();
  });

  test('finds a credential by auth index, then by auth file name', () => {
    const credentials = normalizeAntigravityRelayQuota(payload);
    expect(findAntigravityRelayCredential(credentials, file('other.json', 'ag-2'))?.email).toBe(
      'b@example.com'
    );
    expect(findAntigravityRelayCredential(credentials, file('antigravity-a.json'))?.email).toBe(
      'a@example.com'
    );
    expect(findAntigravityRelayCredential(credentials, file('unknown.json', 'ag-9'))).toBeNull();
  });

  test('a credential the proxy has not seen maps to empty card data', () => {
    expect(toAntigravityQuotaData(null)).toEqual({
      groups: [],
      summaryQueriedAt: null,
      models: [],
      modelsQueriedAt: null,
      credits: null,
    });
    expect(toAntigravityQuotaData(normalizeAntigravityRelayQuota(payload)[1]).credits).toBeNull();
  });
});

describe('loading Antigravity quota', () => {
  test('reads only the proxy endpoint, once for overlapping cards, again on refresh', async () => {
    const get = spyOn(apiClient, 'get').mockResolvedValue(payload);
    const request = spyOn(apiCallApi, 'request');
    const t = i18n.t.bind(i18n);
    try {
      const [a, b] = await Promise.all([
        ANTIGRAVITY_CONFIG.fetchQuota(file('antigravity-a.json', 'ag-1'), t),
        ANTIGRAVITY_CONFIG.fetchQuota(file('antigravity-b.json', 'ag-2'), t),
      ]);
      expect(get).toHaveBeenCalledTimes(1);
      expect(get).toHaveBeenCalledWith('/antigravity/quota');
      expect(a.summaryQueriedAt).toBe(queriedAt);
      expect(a.groups[0].label).toBe('Gemini Models');
      expect(b.summaryQueriedAt).toBeNull();

      await ANTIGRAVITY_CONFIG.fetchQuota(file('antigravity-a.json', 'ag-1'), t);
      expect(get).toHaveBeenCalledTimes(2);
      expect(get.mock.calls.every(([url]) => url === '/antigravity/quota')).toBe(true);
      expect(request).not.toHaveBeenCalled();
    } finally {
      get.mockRestore();
      request.mockRestore();
    }
  });

  test('keeps the status of a proxy without the endpoint', async () => {
    const get = spyOn(apiClient, 'get').mockRejectedValue(
      Object.assign(new Error('Not Found'), { status: 404 })
    );
    try {
      await expect(
        ANTIGRAVITY_CONFIG.fetchQuota(file('antigravity-a.json', 'ag-1'), i18n.t.bind(i18n))
      ).rejects.toMatchObject({ status: 404 });
    } finally {
      get.mockRestore();
    }
  });
});

describe('AntigravityQuotaBody', () => {
  const emptyText = i18n.getFixedT('en')('antigravity_quota.relay_empty');

  test('explains the empty state when the proxy has no record for the credential', () => {
    const markup = render(successState(null));
    expect(markup).toContain(emptyText);
    expect(markup).toContain('starts a session through the proxy');
    expect(markup).not.toContain('remaining');
  });

  test('explains the empty state when no part was ever queried', () => {
    expect(render(successState(1))).toContain(emptyText);
  });

  test('shows summary, per-model quota and credits with the time each was seen', () => {
    const time = formatQueriedAtTime(queriedAt) as string;
    const markup = render(successState(0));

    expect(markup).not.toContain(emptyText);
    expect(markup).toContain(`<div class="quotaAsOf">Summary as of ${time}</div>`);
    expect(markup.match(new RegExp(`>as of ${time}<`, 'g'))).toHaveLength(2);

    // Summary buckets: the paused 5-hour bucket is not reported as available.
    expect(markup).toContain('Gemini models');
    expect(markup).toContain('Weekly limit');
    expect(markup).toContain('42% remaining');
    expect(markup).toContain('100% remaining');
    expect(markup).not.toContain('Quota available');

    // Per-model rows.
    expect(markup).toContain('>Models</span>');
    expect(markup).toContain('Gemini 3 Pro');
    expect(markup).toContain('80% remaining');
    expect(markup).toContain('Refreshes in 3h 10m');
    expect(markup).toContain('title="claude-sonnet-4-6">claude-sonnet-4-6</span>');
    expect(markup).toContain('0% remaining');

    // Tier and credits.
    expect(markup).toContain('<span class="premiumPlanValue">Ultra</span>');
    expect(markup).toContain(`<span class="codexPlanValue">${amount(25000)}</span>`);
  });

  test('leaves out a part the proxy has not seen', () => {
    const state = successState(0);
    const markup = render({ ...state, modelsQueriedAt: null, credits: null });
    expect(markup).toContain('Summary as of');
    expect(markup).not.toContain('>Models</span>');
    expect(markup).not.toContain('title="gemini-3-pro"');
    expect(markup).not.toContain('premiumPlanValue');
  });
});

describe('no Google calls', () => {
  const collect = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return collect(path);
      return /\.(ts|tsx)$/.test(name) ? [path] : [];
    });

  test('the panel source never names Google Antigravity endpoints', () => {
    const forbidden =
      /cloudcode-pa|retrieveUserQuota|fetchAvailableModels|loadCodeAssist|antigravity\/hub|v1internal/i;
    const offenders = collect(join(import.meta.dir, '../src')).filter((path) =>
      forbidden.test(readFileSync(path, 'utf8'))
    );
    expect(offenders).toEqual([]);
  });
});
