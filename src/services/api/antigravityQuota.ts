/**
 * Antigravity quota the proxy recorded while the official client fetched it.
 *
 * Passive reads only inspect this snapshot (GET /antigravity/quota). An
 * explicit per-account force refresh asks the proxy to invoke the official
 * Antigravity CLI for that single account (POST /antigravity/quota/refresh).
 * The panel never calls Google's internal quota endpoints itself.
 */
import type {
  AntigravityModelQuota,
  AntigravityQuotaCredits,
  AntigravityQuotaGroup,
  AntigravityQuotaSummaryPayload,
} from '@/types';
import { isRecord } from '@/utils/helpers';
import { normalizeAuthIndex } from '@/utils/authIndex';
import {
  buildAntigravityQuotaGroups,
  formatQuotaAmount,
  normalizeStringValue,
  resolveRemainingFraction,
  resolveResetMs,
} from '@/utils/quota';
import { apiClient } from './client';

export interface AntigravityRelayCredential {
  authIndex: string;
  authName: string;
  email: string;
  models: { queriedAt: string | null; items: AntigravityModelQuota[] };
  summary: { queriedAt: string | null; groups: AntigravityQuotaGroup[] };
  credits: AntigravityQuotaCredits;
}

const instant = (value: unknown): string | null => {
  const text = normalizeStringValue(value);
  return text && Number.isFinite(Date.parse(text)) ? text : null;
};

const text = (value: unknown): string => normalizeStringValue(value) ?? '';

const normalizeModels = (value: unknown): AntigravityRelayCredential['models'] => {
  const record = isRecord(value) ? value : {};
  const items = Array.isArray(record.items) ? record.items : [];
  return {
    queriedAt: instant(record.queried_at),
    items: items.flatMap((item): AntigravityModelQuota[] => {
      if (!isRecord(item)) return [];
      const model = text(item.model);
      if (!model) return [];
      const resetTime = instant(item.reset_time);
      return [
        {
          model,
          displayName: normalizeStringValue(item.display_name),
          remainingFraction: resolveRemainingFraction(item.remaining_fraction, resetTime),
          resetTime,
          resetAtMs: resolveResetMs([resetTime]),
        },
      ];
    }),
  };
};

const normalizeSummary = (value: unknown): AntigravityRelayCredential['summary'] => {
  const record = isRecord(value) ? value : {};
  return {
    queriedAt: instant(record.queried_at),
    groups: buildAntigravityQuotaGroups({
      groups: Array.isArray(record.groups) ? record.groups.filter(isRecord) : [],
    } as AntigravityQuotaSummaryPayload),
  };
};

/** One credit entry: a bare amount, or Google's `{ creditType, creditAmount }`. */
const creditEntry = (value: unknown): { type: string | null; amount: string } | null => {
  if (!isRecord(value)) {
    const amount = formatQuotaAmount(value);
    return amount === null ? null : { type: null, amount };
  }
  const amount = formatQuotaAmount(
    value.creditAmount ?? value.credit_amount ?? value.amount ?? value.value
  );
  if (amount === null) return null;
  return { type: normalizeStringValue(value.creditType ?? value.credit_type), amount };
};

/** The proxy passes the balance through as it saw it, so its shape is open. */
export const formatAntigravityCredits = (value: unknown): string | null => {
  const entries = (Array.isArray(value) ? value : [value])
    .map(creditEntry)
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  if (entries.length === 0) return null;
  if (entries.length === 1) return entries[0].amount;
  return entries.map(({ type, amount }) => (type ? `${type}: ${amount}` : amount)).join(', ');
};

const normalizeCredits = (value: unknown): AntigravityQuotaCredits => {
  const record = isRecord(value) ? value : {};
  return {
    queriedAt: instant(record.queried_at),
    tier: normalizeStringValue(record.tier),
    availableCredits: formatAntigravityCredits(record.available_credits),
  };
};

export function normalizeAntigravityRelayQuota(payload: unknown): AntigravityRelayCredential[] {
  const list = isRecord(payload) && Array.isArray(payload.credentials) ? payload.credentials : [];
  return list.filter(isRecord).map((entry) => ({
    authIndex: normalizeAuthIndex(entry.auth_index) ?? '',
    authName: text(entry.auth_name),
    email: text(entry.email),
    models: normalizeModels(entry.models),
    summary: normalizeSummary(entry.summary),
    credits: normalizeCredits(entry.credits),
  }));
}

/** Match by auth index first; the auth file name covers a proxy that left it out. */
export function findAntigravityRelayCredential(
  credentials: readonly AntigravityRelayCredential[],
  file: { name: string; authIndex?: unknown; auth_index?: unknown }
): AntigravityRelayCredential | null {
  const authIndex = normalizeAuthIndex(file.auth_index ?? file.authIndex);
  return (
    (authIndex && credentials.find((entry) => entry.authIndex === authIndex)) ||
    credentials.find((entry) => entry.authName !== '' && entry.authName === file.name) ||
    null
  );
}

let inflight: Promise<AntigravityRelayCredential[]> | null = null;

const ANTIGRAVITY_FORCE_REFRESH_TIMEOUT_MS = 60_000;

export const antigravityQuotaApi = {
  /**
   * Reads every credential's recorded quota. A quota page loads many cards at
   * once, so callers that overlap share one request.
   */
  list(): Promise<AntigravityRelayCredential[]> {
    inflight ??= apiClient
      .get<unknown>('/antigravity/quota')
      .then(normalizeAntigravityRelayQuota)
      .finally(() => {
        inflight = null;
      });
    return inflight;
  },

  /**
   * Explicitly asks the proxy to run the official Antigravity CLI usage check
   * for one account, then reads a fresh quota snapshot.
   */
  async refresh(file: {
    name: string;
    authIndex?: unknown;
    auth_index?: unknown;
  }): Promise<AntigravityRelayCredential[]> {
    const authIndex = normalizeAuthIndex(file.auth_index ?? file.authIndex);
    const payload: Record<string, string> = {};
    if (authIndex) payload.auth_index = authIndex;
    if (file.name) payload.name = file.name;
    await apiClient.post<unknown>('/antigravity/quota/refresh', payload, {
      timeout: ANTIGRAVITY_FORCE_REFRESH_TIMEOUT_MS,
    });
    const fresh = await apiClient.get<unknown>('/antigravity/quota');
    return normalizeAntigravityRelayQuota(fresh);
  },
};
