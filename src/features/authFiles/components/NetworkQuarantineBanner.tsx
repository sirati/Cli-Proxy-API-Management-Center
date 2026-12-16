import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/Button';
import {
  quarantineRemainingMs,
  type NetworkQuarantineSnapshot,
} from '@/services/api/networkQuarantine';
import { formatBackoffClock } from '@/features/authFiles/outageBackoffClock';
import { createSharedClock } from '@/utils/time/sharedClock';
import styles from './NetworkQuarantineBanner.module.scss';

const clock = createSharedClock({ intervalMs: 1000 });

export type NetworkQuarantineBannerProps = {
  snapshot: NetworkQuarantineSnapshot | null;
  clearing: string | null;
  onClear: (networkHash?: string) => void;
};

/**
 * Live banner for active Antigravity risk-guard network quarantines with a
 * manual clear button so operators never have to restart the proxy to resume.
 */
export function NetworkQuarantineBanner({
  snapshot,
  clearing,
  onClear,
}: NetworkQuarantineBannerProps) {
  if (!snapshot || snapshot.quarantines.length === 0) return null;
  return <LiveQuarantines snapshot={snapshot} clearing={clearing} onClear={onClear} />;
}

function LiveQuarantines({
  snapshot,
  clearing,
  onClear,
}: {
  snapshot: NetworkQuarantineSnapshot;
  clearing: string | null;
  onClear: (networkHash?: string) => void;
}) {
  const now = useSyncExternalStore(clock.subscribe, clock.getSnapshot, clock.getSnapshot);

  return (
    <section className={styles.banner} aria-live="polite">
      <header className={styles.header}>
        <div className={styles.heading}>
          <span className={styles.title}>Network quarantine active</span>
          <span className={styles.hint}>
            Antigravity credentials sharing a quarantined network identity are refused locally until
            the quarantine expires or is cleared.
          </span>
        </div>
        {snapshot.quarantines.length > 1 && (
          <Button
            size="sm"
            variant="danger"
            loading={clearing === '__all__'}
            disabled={clearing !== null}
            onClick={() => onClear()}
          >
            Clear all
          </Button>
        )}
      </header>
      <ul className={styles.list}>
        {snapshot.quarantines.map((item) => {
          const remainingMs = quarantineRemainingMs(item, snapshot.receivedAtMs, now);
          const isClearing = clearing === item.networkHash || clearing === '__all__';
          return (
            <li className={styles.row} key={item.networkHash}>
              <div className={styles.details}>
                <span className={styles.hash}>{item.networkHash}</span>
                {item.reason && <span className={styles.reason}>{item.reason}</span>}
                <span className={styles.counter}>
                  {remainingMs > 0 ? `${formatBackoffClock(remainingMs)} remaining` : 'Expiring'}
                </span>
                {item.triggerCredentialHash && (
                  <span className={styles.meta}>trigger {item.triggerCredentialHash}</span>
                )}
              </div>
              <Button
                size="sm"
                variant="danger"
                loading={isClearing}
                disabled={clearing !== null}
                onClick={() => onClear(item.networkHash)}
              >
                Clear quarantine
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
