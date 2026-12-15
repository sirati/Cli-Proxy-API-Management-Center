/**
 * Keeps every mounted Antigravity quota card on the proxy's latest record.
 *
 * The proxy only copies the quota the official Antigravity client fetched, so
 * a user has nothing to refresh. Cards subscribe while they are mounted; one
 * timer re-reads GET /antigravity/quota for all of them and writes each card's
 * state. Nothing here calls Google.
 *
 * React-free, with injectable timers and reader, so tests drive it directly.
 */

import type { AuthFileItem } from '@/types';
import {
  antigravityQuotaApi,
  findAntigravityRelayCredential,
  type AntigravityRelayCredential,
} from '@/services/api/antigravityQuota';
import {
  captureQuotaCacheGeneration,
  commitIfQuotaCacheCurrent,
  useQuotaStore,
} from '@/stores/useQuotaStore';
import { getStatusFromError } from '@/utils/quota/formatters';
import { getQuotaCacheKey } from '@/utils/quota/identity';
import { ANTIGRAVITY_CONFIG, toAntigravityQuotaData } from './data';

/** The record changes only when the Antigravity client asks again. */
export const ANTIGRAVITY_QUOTA_POLL_MS = 30_000;

export interface AntigravityQuotaFeedOptions {
  intervalMs?: number;
  list?: () => Promise<AntigravityRelayCredential[]>;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  /** Runs the first read soon, so cards mounted together share it. */
  defer?: (fn: () => void) => void;
  /** Periodic reads pause while the browser tab is hidden. */
  isHidden?: () => boolean;
}

export interface AntigravityQuotaFeed {
  /** Follow a card's credential until the returned function is called. */
  subscribe(getFile: () => AuthFileItem | null): () => void;
  /** Read once now for every subscribed card. */
  read(): Promise<void>;
  subscriberCount(): number;
}

const browserHidden = () =>
  typeof document !== 'undefined' && document.visibilityState === 'hidden';

export function createAntigravityQuotaFeed(
  options: AntigravityQuotaFeedOptions = {}
): AntigravityQuotaFeed {
  const {
    intervalMs = ANTIGRAVITY_QUOTA_POLL_MS,
    list = () => antigravityQuotaApi.list(),
    setTimer = (fn, ms) => setInterval(fn, ms),
    clearTimer = (id) => clearInterval(id as ReturnType<typeof setInterval>),
    defer = (fn) => void Promise.resolve().then(fn),
    isHidden = browserHidden,
  } = options;

  const subscribers = new Set<() => AuthFileItem | null>();
  let timerId: unknown = null;
  let readQueued = false;

  const currentFiles = (): AuthFileItem[] => {
    const byKey = new Map<string, AuthFileItem>();
    subscribers.forEach((getFile) => {
      const file = getFile();
      if (file) byKey.set(getQuotaCacheKey(file), file);
    });
    return [...byKey.values()];
  };

  const read = async () => {
    readQueued = false;
    const files = currentFiles();
    if (files.length === 0) return;
    const generation = captureQuotaCacheGeneration();
    const setQuota = useQuotaStore.getState().setAntigravityQuota;

    // Only a card with nothing yet shows loading; one already showing a
    // record keeps it while the feed re-reads.
    setQuota((prev) => {
      const fresh = files.filter((file) => {
        const status = prev[getQuotaCacheKey(file)]?.status;
        return status === undefined || status === 'idle';
      });
      if (fresh.length === 0) return prev;
      const next = { ...prev };
      fresh.forEach((file) => {
        next[getQuotaCacheKey(file)] = ANTIGRAVITY_CONFIG.buildLoadingState();
      });
      return next;
    });

    let credentials: AntigravityRelayCredential[];
    try {
      credentials = await list();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      const status = getStatusFromError(err);
      // A record already shown stays: it is still the last thing Antigravity asked.
      setQuota((prev) => {
        const next = { ...prev };
        files.forEach((file) => {
          const key = getQuotaCacheKey(file);
          if (next[key]?.status === 'success') return;
          commitIfQuotaCacheCurrent(
            generation,
            () => {
              next[key] = ANTIGRAVITY_CONFIG.buildErrorState(message, status);
            },
            file.name
          );
        });
        return next;
      });
      return;
    }

    setQuota((prev) => {
      const next = { ...prev };
      files.forEach((file) => {
        commitIfQuotaCacheCurrent(
          generation,
          () => {
            next[getQuotaCacheKey(file)] = ANTIGRAVITY_CONFIG.buildSuccessState(
              toAntigravityQuotaData(findAntigravityRelayCredential(credentials, file))
            );
          },
          file.name
        );
      });
      return next;
    });
  };

  return {
    subscribe(getFile) {
      subscribers.add(getFile);
      if (!readQueued) {
        readQueued = true;
        defer(() => void read());
      }
      if (timerId === null) {
        timerId = setTimer(() => {
          if (!isHidden()) void read();
        }, intervalMs);
      }
      return () => {
        subscribers.delete(getFile);
        if (subscribers.size === 0 && timerId !== null) {
          clearTimer(timerId);
          timerId = null;
        }
      };
    },
    read,
    subscriberCount: () => subscribers.size,
  };
}

/** The app-wide feed. Import this rather than making another one. */
export const ANTIGRAVITY_QUOTA_FEED = createAntigravityQuotaFeed();
