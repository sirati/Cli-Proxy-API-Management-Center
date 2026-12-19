import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '../src/i18n/index';
import { normalizeAuthFilesResponse } from '../src/services/api/authFiles';
import { ProviderStatusTooltip } from '../src/components/providers/ProviderStatusBar';
import { AuthFileStatusBars } from '../src/features/authFiles/components/AuthFileStatusBars';
import {
  mergeRecentRequestBucketGroups,
  quotaStatusBarsFromRecentRequests,
  statusBarDataFromRecentRequests,
} from '../src/utils/recentRequests';
import type { AuthFileItem, AuthFilesResponse } from '../src/types/authFile';

await i18n.changeLanguage('en');

const antigravitySlot = {
  time: '10:00-10:10',
  success: 3,
  failed: 1,
  control_plane: 2,
  proxy_rejected: 2,
  quota_buckets: {
    general: { success: 2, failed: 1, proxy_rejected: 0 },
    gemini: { success: 1, failed: 0, proxy_rejected: 1 },
    '3p': { success: 0, failed: 0, proxy_rejected: 1 },
  },
};

function antigravityFile(): AuthFileItem {
  const response = normalizeAuthFilesResponse({
    files: [{ name: 'ag.json', provider: 'antigravity', recent_requests: [antigravitySlot] }],
  } as unknown as AuthFilesResponse);
  return response.files[0];
}

const statusData = (file: AuthFileItem) =>
  statusBarDataFromRecentRequests(file.recentRequests ?? []);

describe('Antigravity quota bucket status bars', () => {
  test('normalization keeps the per-bucket split from quota_buckets', () => {
    const file = antigravityFile();
    const slot = file.recentRequests?.[0];
    expect(slot?.quotaBuckets).toEqual({
      general: { success: 2, failed: 1, proxyRejected: 0 },
      gemini: { success: 1, failed: 0, proxyRejected: 1 },
      thirdParty: { success: 0, failed: 0, proxyRejected: 1 },
    });
  });

  test('each bucket bar counts proxy rejections as errors in its colour and rate', () => {
    const bars = quotaStatusBarsFromRecentRequests(antigravityFile().recentRequests ?? []);
    expect(bars).not.toBeNull();
    const last = (key: 'general' | 'gemini' | 'thirdParty') => bars![key].blockDetails.at(-1)!;

    expect(last('general')).toMatchObject({ success: 2, failure: 1, proxyRejected: 0 });
    expect(last('general').rate).toBeCloseTo(2 / 3);
    expect(last('gemini')).toMatchObject({ success: 1, failure: 0, proxyRejected: 1, rate: 0.5 });
    expect(last('thirdParty')).toMatchObject({ success: 0, proxyRejected: 1, rate: 0 });
    expect(bars!.thirdParty.blocks.at(-1)).toBe('failure');
    expect(bars!.gemini.successRate).toBe(50);
    expect(bars!.gemini.rejectedCountsAsFailure).toBe(true);
  });

  test('the single bar keeps proxy rejections out of its rate', () => {
    const bar = statusData(antigravityFile());
    expect(bar.blockDetails.at(-1)!.rate).toBe(0.75);
    expect(bar.rejectedCountsAsFailure).toBeUndefined();
  });

  test('returns null without a per-bucket split', () => {
    expect(quotaStatusBarsFromRecentRequests([{ success: 1, failed: 0 }])).toBeNull();
  });

  test('merging bucket groups sums the per-bucket split', () => {
    const merged = mergeRecentRequestBucketGroups([[antigravitySlot], [antigravitySlot]] as never);
    expect(merged[0].quotaBuckets?.gemini).toEqual({ success: 2, failed: 0, proxyRejected: 2 });
  });

  test('renders three labelled bars for Antigravity and one bar otherwise', () => {
    const file = antigravityFile();
    const html = renderToStaticMarkup(
      createElement(AuthFileStatusBars, { file, statusData: statusData(file), styles: {} })
    );
    expect(html).toContain('General');
    expect(html).toContain('Gemini weekly');
    expect(html).toContain('Claude/3p weekly');

    const plain: AuthFileItem = { name: 'codex.json', recentRequests: [{ success: 1, failed: 0 }] };
    const plainHtml = renderToStaticMarkup(
      createElement(AuthFileStatusBars, { file: plain, statusData: statusData(plain), styles: {} })
    );
    expect(plainHtml).not.toContain('Gemini weekly');
  });

  test('the tooltip lists successes, upstream errors and proxy rejections separately', () => {
    const detail = {
      success: 1,
      failure: 2,
      controlPlane: 0,
      proxyRejected: 3,
      rate: 1 / 6,
      startTime: 0,
      endTime: 600_000,
    };
    const html = renderToStaticMarkup(
      createElement(ProviderStatusTooltip, { detail, rejectedCountsAsFailure: true })
    );
    expect(html).toContain('Success 1');
    expect(html).toContain('Upstream errors 2');
    expect(html).toContain('Proxy rejected 3');

    const quiet = renderToStaticMarkup(
      createElement(ProviderStatusTooltip, {
        detail: { ...detail, proxyRejected: 0, rate: 1 / 3 },
      })
    );
    expect(quiet).toContain('Upstream errors 2');
    expect(quiet).not.toContain('Proxy rejected');
  });
});
