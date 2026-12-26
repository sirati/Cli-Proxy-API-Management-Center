import { afterAll, afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '../src/i18n/index';
import { authFilesApi } from '../src/services/api/authFiles';
import { apiClient } from '../src/services/api/client';
import { buildRoutingBoard, routingApi } from '../src/services/api/routing';
import {
  buildRoutingPlan,
  draftFromBoard,
  moveMember,
  resolveRoute,
} from '../src/features/routing/logic';
import { LiveRoutingPools } from '../src/features/routing/components/LiveRoutingPools';
import { TierLadder } from '../src/features/routing/components/TierLadder';
import { PolicyPanel } from '../src/features/routing/components/PolicyPanel';
import type { AuthFileItem } from '../src/types/authFile';
import type { LiveRoutingSnapshot } from '../src/types/routing';

const RAW = {
  routing: { strategy: 'round-robin' },
  'api-keys': {
    codex: [{ name: 'opencode', priority: 20, keys: [{ 'api-key': 'sk-codex-aaaa' }] }],
    claude: [
      { name: 'claude-off', keys: [{ 'api-key': 'sk-claude-bbbb', 'excluded-models': ['*'] }] },
    ],
  },
};
const FILES: AuthFileItem[] = [
  { name: 'main.json', type: 'codex', email: 'main@example.com', priority: 0 },
  { name: 'runtime', type: 'gemini', runtimeOnly: true },
];

/** One card's markup: from its key to the next card. */
const cardMarkup = (html: string, key: string): string => {
  const rest = html.slice(html.indexOf(`data-member-key="${key}"`));
  const next = rest.indexOf('data-member-key=', 1);
  return next < 0 ? rest : rest.slice(0, next);
};

const restores: Array<{ mockRestore: () => void }> = [];
afterEach(() => {
  restores.splice(0).forEach((spy) => spy.mockRestore());
});

// i18n is a process-wide singleton shared with other test files.
const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

describe('routing board rendering', () => {
  test('renders tiers on a rail with drop gaps, states and accessible controls', async () => {
    await i18n.changeLanguage('zh-CN');
    const board = buildRoutingBoard(RAW, FILES);
    const draft = draftFromBoard(board);
    const html = renderToStaticMarkup(
      createElement(TierLadder, {
        members: new Map(board.members.map((member) => [member.key, member])),
        draft,
        preview: resolveRoute(board, draft, { channels: {}, credentials: {} }, null, 0),
        priorities: {
          'key:codex:0:0': 20,
          'key:claude:0:0': 0,
          'cred:main.json': 0,
          'cred:runtime': 0,
        },
        model: null,
        nowMs: 0,
        theme: 'light',
        entryControl: null,
        onMove: () => {},
        onStep: () => {},
        onEditWeights: () => {},
      })
    );
    expect(html).toContain('请求进入');
    expect(html).toContain('首选');
    expect(html).toContain('备用 1');
    expect(html).toContain('正在承接请求');
    expect(html).toContain('整层不可用时转入下一层');
    expect(html).toContain('main@example.com');
    expect(html).toContain('aria-haspopup="menu"');
    // Runtime-only credentials show a lock instead of a drag handle and are not draggable.
    expect(html).toMatch(/draggable="false"[^>]*data-member-key="cred:runtime"/);
    expect(html).not.toContain('sk-codex-aaaa');
  });

  test('API keys show their configured disabled state; only enabled ones note missing cooldowns', async () => {
    await i18n.changeLanguage('zh-CN');
    const board = buildRoutingBoard(RAW, FILES);
    const draft = draftFromBoard(board);
    const html = renderToStaticMarkup(
      createElement(TierLadder, {
        members: new Map(board.members.map((member) => [member.key, member])),
        draft,
        preview: resolveRoute(board, draft, { channels: {}, credentials: {} }, null, 0),
        priorities: {},
        model: null,
        nowMs: 0,
        theme: 'light',
        entryControl: null,
        onMove: () => {},
        onStep: () => {},
        onEditWeights: () => {},
      })
    );
    // CSS Modules are not compiled under bun:test; the route state drives the dimmed style.
    const cardState = (key: string) =>
      html.match(new RegExp(`data-member-key="${key}" data-state="([^"]*)"`))?.[1] ?? '';

    // Disabled in configuration: reliable, so marked and dimmed, with no cooldown note.
    const disabledKey = cardMarkup(html, 'key:claude:0:0');
    expect(disabledKey).toContain('已停用');
    expect(disabledKey).not.toContain('无冷却信息');
    expect(cardState('key:claude:0:0')).toBe('disabled');

    // Enabled API key: normal; the missing-runtime-state note lives in its tooltip, not inline.
    const enabledKey = cardMarkup(html, 'key:codex:0:0');
    const cardTitle = (key: string) =>
      html.match(new RegExp(`title="([^"]*)" data-member-key="${key}"`))?.[1] ?? '';
    expect(cardTitle('key:codex:0:0')).toContain('无冷却信息');
    expect(enabledKey).not.toContain('无冷却信息');
    expect(cardTitle('key:claude:0:0')).not.toContain('无冷却信息');
    expect(enabledKey).not.toContain('已停用');
    expect(cardState('key:codex:0:0')).toBe('serving');

    // Credentials report real runtime state and never carry the note.
    expect(cardMarkup(html, 'cred:main.json')).not.toContain('无冷却信息');
  });

  test('the strategy picker is a keyboard radio group', async () => {
    await i18n.changeLanguage('en');
    const html = renderToStaticMarkup(
      createElement(PolicyPanel, {
        settings: {
          strategy: 'weighted-round-robin',
          claudeWeeklyResetFirst: false,
          sessionAffinity: false,
          sessionAffinityTTL: '1h',
          sessionAffinitySubagents: true,
          sessionAffinityRebindOn: 'any',
          requestRetry: 3,
          maxRetryCredentials: 0,
        },
        onChange: () => {},
      })
    );
    expect(html).toContain('role="radiogroup"');
    expect(html).toMatch(/role="radio" aria-checked="true" tabindex="0"[^>]*>.*Weighted/);
    expect(html).toContain('Requests are split across the tier by weight.');
  });

  test('policy explanations sit in InfoTips after their labels, controls stay described', async () => {
    await i18n.changeLanguage('en');
    const html = renderToStaticMarkup(
      createElement(PolicyPanel, {
        settings: {
          strategy: 'round-robin',
          claudeWeeklyResetFirst: false,
          sessionAffinity: true,
          sessionAffinityTTL: '1h',
          sessionAffinitySubagents: true,
          sessionAffinityRebindOn: 'quota',
          requestRetry: 1,
          maxRetryCredentials: 0,
        },
        onChange: () => {},
      })
    );
    const tips = html.match(/<button\b[^>]*data-info-tip=""[^>]*>/g) ?? [];
    const attr = (tag: string, name: string) =>
      tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? '';
    expect(tips.map((tip) => attr(tip, 'aria-label'))).toEqual([
      'More information about Gateway policy',
      'More information about Weekly + 5h quota scheduler',
      'More information about Within a tier',
      'More information about Session affinity',
      'More information about Rebind on failure',
      'More information about Subagents inherit',
      'More information about Binding TTL',
      'More information about Retry rounds',
      'More information about Credentials per round',
    ]);

    // The strategy tip compares all three strategies, not just the selected one.
    const strategyTip = html.slice(html.indexOf(tips[2]), html.indexOf(tips[3]));
    for (const key of ['round_robin', 'weighted_round_robin', 'fill_first']) {
      expect(strategyTip).toContain(i18n.t(`routing.strategy_${key}_desc`));
    }

    // Every explanation lives only in a hidden copy, never as a visible line.
    for (const key of [
      'weekly_scheduler_desc',
      'affinity_desc',
      'affinity_rebind_desc',
      'affinity_subagents_desc',
      'affinity_ttl_desc',
      'request_retry_desc',
      'max_retry_credentials_desc',
    ]) {
      const text = i18n.t(`routing.${key}`);
      expect(html.split(text).length - 1).toBe(1);
      expect(html).toMatch(new RegExp(`<span id="[^"]+" hidden="">${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</span>`));
    }

    // Number inputs: named by a real <label for>, described by their explanation.
    for (const [label, desc] of [
      ['request_retry', 'request_retry_desc'],
      ['max_retry_credentials', 'max_retry_credentials_desc'],
    ]) {
      const labelTag = html.match(
        new RegExp(`<label for="([^"]+)"[^>]*>${i18n.t(`routing.${label}`)}</label>`)
      );
      expect(labelTag).not.toBeNull();
      const input = html.match(new RegExp(`<input[^>]*id="${labelTag![1]}"[^>]*>`))?.[0] ?? '';
      const descId = attr(input, 'aria-describedby');
      expect(html).toContain(`<span id="${descId}" hidden="">${i18n.t(`routing.${desc}`)}</span>`);
    }
    // The affinity switch is described by the same hidden copy its InfoTip uses.
    const affinityTip = tips[3];
    const switches = html.match(/<input type="checkbox"[^>]*>/g) ?? [];
    expect(attr(switches[1] ?? '', 'aria-describedby')).toBe(attr(affinityTip, 'aria-describedby'));
  });

  test('renders live routing pools with exact next pick, cohort cutoff, burn pacing, and sticky counts', async () => {
    await i18n.changeLanguage('en');
    const snapshot: LiveRoutingSnapshot = {
      observed_at: '2026-12-26T18:00:00Z',
      policy: {
        strategy: 'round-robin',
        claude_weekly_reset_first: true,
        weekly_cohort_max_spread_hours: 12,
        session_affinity: true,
        session_affinity_ttl: '1h',
        session_affinity_subagents: true,
        session_affinity_rebind_on: 'any',
        outage_hold_enabled: true,
        request_retry: 3,
        max_retry_credentials: 0,
        agy_usage_polling: true,
      },
      session_affinity: { total_active: 5, by_auth_index: {} },
      outage_backoffs: [],
      credentials_by_index: {},
      pools: [
        {
          id: 'antigravity:gemini',
          provider: 'antigravity',
          bucket: 'gemini',
          label: 'Antigravity · Gemini',
          sample_model: 'gemini-4-neon',
          scheduler_mode: 'weekly_5h_paced',
          fallback_strategy: 'round-robin',
          active_priority: 0,
          min_weekly_reset_at: '2026-12-27T06:00:00Z',
          cohort_cutoff_at: '2026-12-27T18:00:00Z',
          next_auth_id: 'agy-a.json',
          next_auth_index: 'idx-a',
          next_auth_name: 'a@example.com',
          total_active_sessions: 5,
          members: [
            {
              auth_id: 'agy-a.json',
              auth_index: 'idx-a',
              auth_name: 'a@example.com',
              provider: 'antigravity',
              priority: 0,
              weight: 1,
              state: 'next',
              rank: 1,
              active_sessions: 2,
              quota: {
                bucket: 'gemini',
                weekly_running: true,
                weekly_reset_at: '2026-12-27T06:00:00Z',
                weekly_remaining: 0.45,
                in_weekly_cohort: true,
                has_five_hour: true,
                five_hour_running: true,
                five_hour_reset_at: '2026-12-26T21:00:00Z',
                five_hour_remaining: 0.65,
                burn_rate_per_hour: 0.14,
                target_rate_per_hour: 0.22,
                pacing_rho: 0.64,
                u_deadline: 1.0,
                m_5h: 0.94,
                score: 0.94,
              },
            },
            {
              auth_id: 'agy-b.json',
              auth_index: 'idx-b',
              auth_name: 'b@example.com',
              provider: 'antigravity',
              priority: 0,
              weight: 1,
              state: 'deferred_cohort',
              active_sessions: 3,
              quota: {
                bucket: 'gemini',
                weekly_running: true,
                weekly_reset_at: '2026-12-28T06:00:00Z',
                weekly_remaining: 0.9,
                weekly_delta_hours: 24,
                in_weekly_cohort: false,
                has_five_hour: true,
                five_hour_running: false,
                unstarted_five_hour: true,
              },
            },
          ],
        },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(LiveRoutingPools, {
        snapshot,
        nowMs: Date.parse('2026-12-26T18:00:01Z'),
        selectedModel: null,
        onSelectModel: () => {},
      })
    );
    expect(html).toContain('Antigravity · Gemini');
    expect(html).toContain('#1 Next');
    expect(html).toContain('Outside 12h (+24.0h)');
    expect(html).toContain('ρ 0.64');
    expect(html).toContain('0.94');
    expect(html).toContain('3 sticky');
    expect(html).toContain('Preview gemini-4-neon');
  });

  test('the preview caveat is an InfoTip on the entry label, not a footnote', async () => {
    await i18n.changeLanguage('en');
    const board = buildRoutingBoard(RAW, FILES);
    const draft = draftFromBoard(board);
    const html = renderToStaticMarkup(
      createElement(TierLadder, {
        members: new Map(board.members.map((member) => [member.key, member])),
        draft,
        preview: resolveRoute(board, draft, { channels: {}, credentials: {} }, null, 0),
        priorities: {},
        model: null,
        nowMs: 0,
        theme: 'light',
        entryControl: null,
        onMove: () => {},
        onStep: () => {},
        onEditWeights: () => {},
      })
    );
    expect(html).toContain('aria-label="More information about Request in"');
    expect(html).toContain(`hidden="">${i18n.t('routing.footnote')}</span>`);
  });

  test('styles respect reduced motion and the route is registered behind navigation', () => {
    const page = readFileSync('src/features/routing/RoutingPage.module.scss', 'utf8');
    const card = readFileSync('src/features/routing/components/MemberCard.module.scss', 'utf8');
    const bar = readFileSync('src/features/routing/components/RoutingSaveBar.module.scss', 'utf8');
    const livePools = readFileSync(
      'src/features/routing/components/LiveRoutingPools.module.scss',
      'utf8'
    );
    expect(page).toContain('@media (prefers-reduced-motion: reduce)');
    expect(card).toContain('@media (prefers-reduced-motion: reduce)');
    expect(bar).toContain('@media (prefers-reduced-motion: reduce)');
    expect(livePools).toContain('@media (prefers-reduced-motion: reduce)');
    expect(readFileSync('src/router/MainRoutes.tsx', 'utf8')).toContain(
      "{ path: '/routing', element: <RoutingPage /> }"
    );
    expect(readFileSync('src/components/layout/MainLayout.tsx', 'utf8')).toContain(
      "labelKey: 'nav.routing'"
    );
  });
});

describe('applying a routing plan', () => {
  const planFor = () => {
    const board = buildRoutingBoard(RAW, FILES);
    const draft = draftFromBoard(board);
    draft.tiers = moveMember(draft.tiers, 'cred:main.json', { kind: 'gap', index: 0 });
    // Joining the runtime-only credential's tier takes its fixed priority.
    draft.tiers = moveMember(draft.tiers, 'key:codex:0:0', { kind: 'tier', tierId: 'p0' });
    draft.settings = { ...draft.settings, sessionAffinity: true };
    return { board, plan: buildRoutingPlan(board, draft) };
  };

  const capturedClient = () => {
    const client = apiClient.captureConnection();
    restores.push(spyOn(apiClient, 'captureConnection').mockReturnValue(client));
    return client;
  };

  test('writes credentials first, then the configuration once against a fresh read', async () => {
    const client = capturedClient();
    const calls: string[] = [];
    const patchFields = mock(async (name: string) => {
      calls.push(`fields:${name}`);
      return {};
    });
    restores.push(spyOn(authFilesApi, 'patchFields').mockImplementation(patchFields));
    restores.push(
      spyOn(client, 'getRaw').mockImplementation((async (url: string) => {
        calls.push(`get:${url}`);
        return { data: RAW, headers: { etag: '"fresh"' } };
      }) as typeof client.getRaw)
    );
    const patch = mock(async (url: string, body: unknown) => {
      calls.push(`patch:${url}`);
      return body;
    });
    restores.push(spyOn(client, 'patch').mockImplementation(patch as typeof client.patch));

    const { board, plan } = planFor();
    const result = await routingApi.applyPlan(board, plan);

    expect(calls).toEqual(['fields:main.json', 'get:/config', 'patch:/config']);
    expect(result.failed).toBeNull();
    expect(result.applied).toEqual(['cred:main.json', 'key:codex:0:0', 'settings']);
    const body = patch.mock.calls[0][1] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(patch).toHaveBeenCalledWith('/config', body, { headers: { 'If-Match': '"fresh"' } });
    expect(body.routing).toEqual({ 'session-affinity': true });
    expect(plan.priorities).toEqual({ 'cred:main.json': 10, 'key:codex:0:0': 0 });
    expect(body['api-keys'].codex[0].keys[0].priority).toBe(0);
  });

  for (const etag of [undefined, '"stale"']) {
    test(`keeps applied credentials when config ETag is ${etag ?? 'missing'}`, async () => {
      const client = capturedClient();
      restores.push(spyOn(authFilesApi, 'patchFields').mockResolvedValue({}));
      restores.push(
        spyOn(client, 'getRaw').mockImplementation((async () => ({
          data: RAW,
          headers: { etag },
        })) as typeof client.getRaw)
      );
      const preconditionFailed = Object.assign(new Error('Precondition failed'), { status: 412 });
      const patch = spyOn(client, 'patch').mockRejectedValue(preconditionFailed);
      restores.push(patch);
      const { board, plan } = planFor();
      const result = await routingApi.applyPlan(board, plan);
      expect(result.applied).toEqual(['cred:main.json']);
      expect(result.failed?.key).toBe('config');
      expect(result.notAttempted).toEqual(['key:codex:0:0', 'settings']);
      if (etag) {
        expect(patch).toHaveBeenCalledTimes(1);
        expect(patch.mock.calls[0][2]).toEqual({ headers: { 'If-Match': etag } });
        expect(result.failed?.error).toBe(preconditionFailed);
      } else {
        expect(patch).not.toHaveBeenCalled();
      }
    });
  }

  test('stops at the first failed credential and reports what was not attempted', async () => {
    restores.push(
      spyOn(authFilesApi, 'patchFields').mockImplementation(async () => {
        throw new Error('boom');
      })
    );
    const patch = spyOn(apiClient, 'patch');
    restores.push(patch);

    const { board, plan } = planFor();
    const result = await routingApi.applyPlan(board, plan);

    expect(result.failed?.key).toBe('cred:main.json');
    expect(result.applied).toEqual([]);
    expect(result.notAttempted).toEqual(['key:codex:0:0', 'settings']);
    expect(patch).not.toHaveBeenCalled();
  });
});
