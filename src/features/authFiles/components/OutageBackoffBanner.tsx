import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { AuthFileItem } from '@/types';
import { outageNextRetryMs, type OutageBackoffSnapshot } from '@/services/api/outageBackoff';
import { formatBackoffClock } from '@/features/authFiles/outageBackoffClock';
import { createSharedClock } from '@/utils/time/sharedClock';
import styles from './OutageBackoffBanner.module.scss';

const clock = createSharedClock({ intervalMs: 1000 });

export type OutageBackoffBannerProps = {
  snapshot: OutageBackoffSnapshot | null;
  files: AuthFileItem[];
};

/** Live view of requests the proxy holds while an upstream model is overloaded. */
export function OutageBackoffBanner({ snapshot, files }: OutageBackoffBannerProps) {
  if (!snapshot || snapshot.backoffs.length === 0) return null;
  return <LiveBackoffs snapshot={snapshot} files={files} />;
}

function LiveBackoffs({
  snapshot,
  files,
}: {
  snapshot: OutageBackoffSnapshot;
  files: AuthFileItem[];
}) {
  const { t } = useTranslation();
  const now = useSyncExternalStore(clock.subscribe, clock.getSnapshot, clock.getSnapshot);
  const accountName = (authIndex: string) =>
    files.find((file) => String(file.authIndex ?? '') === authIndex)?.name ?? authIndex;

  return (
    <section className={styles.banner} aria-live="polite">
      <header className={styles.header}>
        <span className={styles.title}>{t('auth_files.outage_title')}</span>
        <span className={styles.hint}>{t('auth_files.outage_hint')}</span>
      </header>
      <ul className={styles.list}>
        {snapshot.backoffs.map((backoff) => {
          const nextMs = outageNextRetryMs(backoff, snapshot.receivedAtMs, now);
          return (
            <li className={styles.row} key={`${backoff.authIndex}:${backoff.model}`}>
              <span className={styles.target}>
                <span className={styles.model}>{backoff.model}</span>
                {backoff.authIndex && (
                  <span className={styles.account}>{accountName(backoff.authIndex)}</span>
                )}
              </span>
              <span className={styles.counter}>
                {nextMs > 0
                  ? t('auth_files.outage_next_retry', { time: formatBackoffClock(nextMs) })
                  : t('auth_files.outage_retrying')}
              </span>
              <span className={styles.meta}>
                {t('auth_files.outage_queued', { count: backoff.waiting })}
              </span>
              <span className={styles.meta}>
                {t('auth_files.outage_interval', { time: formatBackoffClock(backoff.intervalMs) })}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
