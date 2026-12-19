export type StatusBlockState = 'success' | 'failure' | 'mixed' | 'idle';

export interface StatusBlockDetail {
  success: number;
  failure: number;
  controlPlane: number;
  proxyRejected: number;
  rate: number;
  startTime: number;
  endTime: number;
}

export interface StatusBarData {
  blocks: StatusBlockState[];
  blockDetails: StatusBlockDetail[];
  successRate: number;
  totalSuccess: number;
  totalFailure: number;
  totalControlPlane: number;
  totalProxyRejected: number;
  /** Proxy rejections count as errors in the block colour and success rate. */
  rejectedCountsAsFailure?: boolean;
}

/** Outcome counts of one slot within one Antigravity quota bucket. */
export interface RecentRequestCounts {
  success: number;
  /** Upstream failures. */
  failed: number;
  proxyRejected: number;
}

export const RECENT_REQUEST_QUOTA_BUCKETS = ['general', 'gemini', 'thirdParty'] as const;
export type RecentRequestQuotaBucketKey = (typeof RECENT_REQUEST_QUOTA_BUCKETS)[number];
export type RecentRequestQuotaBuckets = Record<RecentRequestQuotaBucketKey, RecentRequestCounts>;

export interface RecentRequestBucket {
  time?: string;
  success: number;
  failed: number;
  control_plane?: number;
  controlPlane?: number;
  proxy_rejected?: number;
  proxyRejected?: number;
  /** Per Antigravity quota bucket split; present only for Antigravity credentials. */
  quotaBuckets?: RecentRequestQuotaBuckets;
}

export interface RecentRequestUsageEntry {
  success: number;
  failed: number;
  recentRequests: RecentRequestBucket[];
}

export type ApiKeyUsageResponse = Record<
  string,
  Record<
    string,
    {
      success?: unknown;
      failed?: unknown;
      recent_requests?: unknown;
      recentRequests?: unknown;
    }
  >
>;

export const RECENT_REQUEST_BLOCK_COUNT = 20;
const RECENT_REQUEST_BLOCK_DURATION_MS = 10 * 60 * 1000;

const toFiniteNumber = (value: unknown): number => {
  const numberValue = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
};

export function normalizeUsageTotal(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return 0;
    }
    const numberValue = Number(trimmed);
    return Number.isFinite(numberValue) ? numberValue : 0;
  }
  return 0;
}

export function buildRecentRequestCompositeKey(baseUrl: unknown, apiKey: unknown): string {
  const normalizedBaseUrl = String(baseUrl ?? '').trim();
  const normalizedApiKey = String(apiKey ?? '').trim();
  return `${normalizedBaseUrl}|${normalizedApiKey}`;
}

export function normalizeRecentRequestAuthIndex(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value.toString();
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  return null;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const emptyRecentRequestCounts = (): RecentRequestCounts => ({
  success: 0,
  failed: 0,
  proxyRejected: 0,
});

const emptyRecentRequestQuotaBuckets = (): RecentRequestQuotaBuckets => ({
  general: emptyRecentRequestCounts(),
  gemini: emptyRecentRequestCounts(),
  thirdParty: emptyRecentRequestCounts(),
});

const normalizeRecentRequestCounts = (input: unknown): RecentRequestCounts => {
  const record = asRecord(input) ?? {};
  return {
    success: toFiniteNumber(record.success),
    failed: toFiniteNumber(record.failed),
    proxyRejected: toFiniteNumber(record.proxy_rejected ?? record.proxyRejected),
  };
};

/** Reads the backend `quota_buckets` object (keys `general`, `gemini`, `3p`). */
const normalizeRecentRequestQuotaBuckets = (
  input: unknown
): RecentRequestQuotaBuckets | undefined => {
  const record = asRecord(input);
  if (!record) {
    return undefined;
  }
  return {
    general: normalizeRecentRequestCounts(record.general),
    gemini: normalizeRecentRequestCounts(record.gemini),
    thirdParty: normalizeRecentRequestCounts(record['3p'] ?? record.thirdParty),
  };
};

export function normalizeRecentRequestBuckets(input: unknown): RecentRequestBucket[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return input.slice(-RECENT_REQUEST_BLOCK_COUNT).map((item) => {
    const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const time = typeof record.time === 'string' ? record.time : undefined;
    const controlPlane = toFiniteNumber(record.control_plane ?? record.controlPlane);
    const proxyRejected = toFiniteNumber(record.proxy_rejected ?? record.proxyRejected);
    const quotaBuckets = normalizeRecentRequestQuotaBuckets(
      record.quota_buckets ?? record.quotaBuckets
    );

    return {
      ...(time ? { time } : {}),
      success: toFiniteNumber(record.success),
      failed: toFiniteNumber(record.failed),
      ...(controlPlane > 0 ? { controlPlane } : {}),
      ...(proxyRejected > 0 ? { proxyRejected } : {}),
      ...(quotaBuckets ? { quotaBuckets } : {}),
    };
  });
}

export function normalizeRecentRequestUsageEntry(input: unknown): RecentRequestUsageEntry {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      success: 0,
      failed: 0,
      recentRequests: [],
    };
  }

  const record = input as Record<string, unknown>;

  return {
    success: normalizeUsageTotal(record.success),
    failed: normalizeUsageTotal(record.failed),
    recentRequests: normalizeRecentRequestBuckets(record.recent_requests ?? record.recentRequests),
  };
}

export function mergeRecentRequestBucketGroups(
  groups: RecentRequestBucket[][]
): RecentRequestBucket[] {
  const normalizedGroups = groups
    .map((group) => normalizeRecentRequestBuckets(group))
    .filter((group) => group.length > 0);

  if (normalizedGroups.length === 0) {
    return [];
  }

  const mergedLength = Math.min(
    RECENT_REQUEST_BLOCK_COUNT,
    Math.max(...normalizedGroups.map((group) => group.length))
  );
  const merged: RecentRequestBucket[] = Array.from({ length: mergedLength }, () => ({
    success: 0,
    failed: 0,
    controlPlane: 0,
    proxyRejected: 0,
  }));

  normalizedGroups.forEach((group) => {
    const tail = group.slice(-mergedLength);
    const offset = mergedLength - tail.length;

    tail.forEach((bucket, index) => {
      const target = merged[offset + index];
      target.success += bucket.success;
      target.failed += bucket.failed;
      target.controlPlane = (target.controlPlane ?? 0) + (bucket.controlPlane ?? bucket.control_plane ?? 0);
      target.proxyRejected = (target.proxyRejected ?? 0) + (bucket.proxyRejected ?? bucket.proxy_rejected ?? 0);
      if (bucket.quotaBuckets) {
        const quota = (target.quotaBuckets ??= emptyRecentRequestQuotaBuckets());
        RECENT_REQUEST_QUOTA_BUCKETS.forEach((key) => {
          quota[key].success += bucket.quotaBuckets![key].success;
          quota[key].failed += bucket.quotaBuckets![key].failed;
          quota[key].proxyRejected += bucket.quotaBuckets![key].proxyRejected;
        });
      }
      if (!target.time && bucket.time) {
        target.time = bucket.time;
      }
    });
  });

  return merged;
}

export function sumRecentRequests(buckets: RecentRequestBucket[]): {
  success: number;
  failure: number;
} {
  return normalizeRecentRequestBuckets(buckets).reduce(
    (total, bucket) => ({
      success: total.success + bucket.success,
      failure: total.failure + bucket.failed,
    }),
    { success: 0, failure: 0 }
  );
}

export function statusBarDataFromRecentRequests(buckets: RecentRequestBucket[]): StatusBarData {
  return buildStatusBarData(normalizeRecentRequestBuckets(buckets), false);
}

/**
 * Splits Antigravity recent requests into one status bar per quota bucket.
 * Proxy rejections count as errors in each bar's colour. Returns null when the
 * backend sent no per-bucket split (older backend or another provider).
 */
export function quotaStatusBarsFromRecentRequests(
  buckets: RecentRequestBucket[]
): Record<RecentRequestQuotaBucketKey, StatusBarData> | null {
  const normalizedBuckets = normalizeRecentRequestBuckets(buckets);
  if (!normalizedBuckets.some((bucket) => bucket.quotaBuckets)) {
    return null;
  }
  const barFor = (key: RecentRequestQuotaBucketKey): StatusBarData =>
    buildStatusBarData(
      normalizedBuckets.map((bucket) => {
        const counts = bucket.quotaBuckets?.[key] ?? emptyRecentRequestCounts();
        return {
          ...(bucket.time ? { time: bucket.time } : {}),
          success: counts.success,
          failed: counts.failed,
          proxyRejected: counts.proxyRejected,
        };
      }),
      true
    );
  return {
    general: barFor('general'),
    gemini: barFor('gemini'),
    thirdParty: barFor('thirdParty'),
  };
}

function buildStatusBarData(
  normalizedBuckets: RecentRequestBucket[],
  rejectedCountsAsFailure: boolean
): StatusBarData {
  const emptyBucketCount = Math.max(0, RECENT_REQUEST_BLOCK_COUNT - normalizedBuckets.length);
  const blockStats: RecentRequestBucket[] = [
    ...Array.from({ length: emptyBucketCount }, () => ({
      success: 0,
      failed: 0,
      controlPlane: 0,
      proxyRejected: 0,
    })),
    ...normalizedBuckets.slice(-RECENT_REQUEST_BLOCK_COUNT),
  ];

  const now = Date.now();
  const windowStart = now - RECENT_REQUEST_BLOCK_COUNT * RECENT_REQUEST_BLOCK_DURATION_MS;

  const blocks: StatusBlockState[] = [];
  const blockDetails: StatusBarData['blockDetails'] = [];
  let totalSuccess = 0;
  let totalFailure = 0;
  let totalControlPlane = 0;
  let totalProxyRejected = 0;

  blockStats.forEach((bucket, index) => {
    const success = bucket.success;
    const failure = bucket.failed;
    const controlPlane = bucket.controlPlane ?? bucket.control_plane ?? 0;
    const proxyRejected = bucket.proxyRejected ?? bucket.proxy_rejected ?? 0;
    const errors = rejectedCountsAsFailure ? failure + proxyRejected : failure;
    const total = success + errors;

    totalSuccess += success;
    totalFailure += failure;
    totalControlPlane += controlPlane;
    totalProxyRejected += proxyRejected;

    if (total === 0) {
      blocks.push('idle');
    } else if (errors === 0) {
      blocks.push('success');
    } else if (success === 0) {
      blocks.push('failure');
    } else {
      blocks.push('mixed');
    }

    const blockStartTime = windowStart + index * RECENT_REQUEST_BLOCK_DURATION_MS;
    blockDetails.push({
      success,
      failure,
      controlPlane,
      proxyRejected,
      rate: total > 0 ? success / total : -1,
      startTime: blockStartTime,
      endTime: blockStartTime + RECENT_REQUEST_BLOCK_DURATION_MS,
    });
  });

  const total = totalSuccess + totalFailure + (rejectedCountsAsFailure ? totalProxyRejected : 0);

  return {
    blocks,
    blockDetails,
    successRate: total > 0 ? (totalSuccess / total) * 100 : 100,
    totalSuccess,
    totalFailure,
    totalControlPlane,
    totalProxyRejected,
    ...(rejectedCountsAsFailure ? { rejectedCountsAsFailure } : {}),
  };
}
