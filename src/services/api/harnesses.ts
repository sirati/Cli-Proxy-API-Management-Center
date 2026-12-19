/**
 * External CLI binaries that the proxy runs: GET /server/harnesses.
 */

import { apiClient } from './client';
import { normalizeHarnesses, type HarnessStatus } from '@/utils/harnesses';

export type { HarnessStatus };

export const harnessesApi = {
  list: async (): Promise<HarnessStatus[]> =>
    normalizeHarnesses(await apiClient.get<unknown>('/server/harnesses')),
};
