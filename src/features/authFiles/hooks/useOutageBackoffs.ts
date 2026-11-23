import { useCallback, useEffect, useState } from 'react';
import { useInterval } from '@/hooks/useInterval';
import {
  isMissingRoute,
  outageBackoffApi,
  type OutageBackoffSnapshot,
} from '@/services/api/outageBackoff';

/** The queue and wait change on the server; the countdown ticks locally between polls. */
const POLL_MS = 2_000;

/** Polls the proxy's outage backoffs while active. An older proxy without the route is left alone. */
export function useOutageBackoffs(active: boolean): OutageBackoffSnapshot | null {
  const [snapshot, setSnapshot] = useState<OutageBackoffSnapshot | null>(null);
  const [supported, setSupported] = useState(true);

  const load = useCallback(async () => {
    try {
      setSnapshot(await outageBackoffApi.list());
    } catch (error) {
      if (isMissingRoute(error)) {
        setSupported(false);
        setSnapshot(null);
      }
    }
  }, []);

  const polling = active && supported;
  useEffect(() => {
    if (polling) void load();
  }, [polling, load]);
  useInterval(() => void load(), polling ? POLL_MS : null);

  return polling ? snapshot : null;
}
