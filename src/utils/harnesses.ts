/**
 * Normalizes GET /server/harnesses: the external CLI binaries (Codex CLI,
 * sandboxed agy) that the proxy's weekly starters and agy usage polling run.
 */

import { isRecord } from '@/utils/helpers';

export interface HarnessStatus {
  name: string;
  command: string;
  path: string;
  available: boolean;
  /** agy only: whether the command is the agy-namespace sandbox launcher. */
  sandboxed: boolean | null;
  /** The proxy only starts runnable harnesses. */
  runnable: boolean;
  /** Configured features that run this harness; empty means never started. */
  features: string[];
  error: string;
}

export function normalizeHarnesses(raw: unknown): HarnessStatus[] {
  const list = isRecord(raw) && Array.isArray(raw.harnesses) ? raw.harnesses : [];
  return list.filter(isRecord).map((item) => ({
    name: typeof item.name === 'string' ? item.name : '',
    command: typeof item.command === 'string' ? item.command : '',
    path: typeof item.path === 'string' ? item.path : '',
    available: item.available === true,
    sandboxed: typeof item.sandboxed === 'boolean' ? item.sandboxed : null,
    runnable: item.runnable === true,
    features: Array.isArray(item.features)
      ? item.features.filter((f): f is string => typeof f === 'string')
      : [],
    error: typeof item.error === 'string' ? item.error : '',
  }));
}
