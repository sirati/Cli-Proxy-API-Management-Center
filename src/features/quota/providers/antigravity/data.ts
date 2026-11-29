/**
 * Antigravity quota data: the summary, per-model and credit parts the proxy
 * last saw the official client fetch. Nothing here calls Google.
 * React-free and SCSS-free so tests can consume it directly.
 */

import type {
  AntigravityModelQuota,
  AntigravityQuotaCredits,
  AntigravityQuotaGroup,
  AntigravityQuotaState,
  AuthFileItem,
} from '@/types';
import {
  antigravityQuotaApi,
  findAntigravityRelayCredential,
  type AntigravityRelayCredential,
} from '@/services/api/antigravityQuota';
import { isAntigravityFile, isDisabledAuthFile } from '@/utils/quota';
import type { QuotaProviderData } from '../types';

export type AntigravityQuotaData = {
  groups: AntigravityQuotaGroup[];
  summaryQueriedAt: string | null;
  models: AntigravityModelQuota[];
  modelsQueriedAt: string | null;
  credits: AntigravityQuotaCredits | null;
};

const emptyData = (): AntigravityQuotaData => ({
  groups: [],
  summaryQueriedAt: null,
  models: [],
  modelsQueriedAt: null,
  credits: null,
});

/** Map one recorded credential to card data; no record means nothing seen yet. */
export function toAntigravityQuotaData(
  credential: AntigravityRelayCredential | null
): AntigravityQuotaData {
  if (!credential) return emptyData();
  return {
    groups: credential.summary.groups,
    summaryQueriedAt: credential.summary.queriedAt,
    models: credential.models.items,
    modelsQueriedAt: credential.models.queriedAt,
    credits: credential.credits.queriedAt ? credential.credits : null,
  };
}

/** True once the proxy has recorded any part of this credential's quota. */
export const hasAntigravityRelayData = (
  quota: Pick<AntigravityQuotaState, 'summaryQueriedAt' | 'modelsQueriedAt' | 'credits'>
): boolean => Boolean(quota.summaryQueriedAt || quota.modelsQueriedAt || quota.credits?.queriedAt);

/**
 * Reads the proxy's record; a refresh re-reads it and never reaches Google.
 * An older proxy answers 404, which the card already explains as "update the proxy".
 */
const fetchAntigravityQuota = async (file: AuthFileItem): Promise<AntigravityQuotaData> =>
  toAntigravityQuotaData(findAntigravityRelayCredential(await antigravityQuotaApi.list(), file));

export const ANTIGRAVITY_CONFIG: QuotaProviderData<AntigravityQuotaState, AntigravityQuotaData> = {
  type: 'antigravity',
  i18nPrefix: 'antigravity_quota',
  filterFn: (file) => isAntigravityFile(file) && !isDisabledAuthFile(file),
  fetchQuota: fetchAntigravityQuota,
  // The proxy only copies what the Antigravity client fetched; cards follow
  // that record on their own (see quotaFeed.ts), so there is nothing to refresh.
  refreshable: false,
  storeSelector: (state) => state.antigravityQuota,
  storeSetter: 'setAntigravityQuota',
  buildLoadingState: () => ({ status: 'loading', ...emptyData() }),
  buildSuccessState: (data) => ({ status: 'success', ...data }),
  buildErrorState: (message, status) => ({
    status: 'error',
    ...emptyData(),
    error: message,
    errorStatus: status,
  }),
};
