import { useCallback, useEffect, useState } from 'react';
import { useInterval } from '@/hooks/useInterval';
import {
  isMissingRoute,
  networkQuarantineApi,
  type NetworkQuarantineSnapshot,
} from '@/services/api/networkQuarantine';

const POLL_MS = 5_000;

export interface UseNetworkQuarantinesResult {
  snapshot: NetworkQuarantineSnapshot | null;
  clearing: string | null;
  clearQuarantine: (networkHash?: string) => Promise<{ cleared: number }>;
}

/**
 * Polls active Antigravity risk-guard network quarantines while active and
 * exposes a manual clear action. Older proxies without the route are left alone.
 */
export function useNetworkQuarantines(active: boolean): UseNetworkQuarantinesResult {
  const [snapshot, setSnapshot] = useState<NetworkQuarantineSnapshot | null>(null);
  const [supported, setSupported] = useState(true);
  const [clearing, setClearing] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSnapshot(await networkQuarantineApi.list());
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

  const clearQuarantine = useCallback(
    async (networkHash?: string) => {
      const key = networkHash || '__all__';
      setClearing(key);
      try {
        const result = await networkQuarantineApi.clear(networkHash);
        await load();
        return result;
      } finally {
        setClearing((prev) => (prev === key ? null : prev));
      }
    },
    [load]
  );

  return {
    snapshot: polling ? snapshot : null,
    clearing,
    clearQuarantine,
  };
}
