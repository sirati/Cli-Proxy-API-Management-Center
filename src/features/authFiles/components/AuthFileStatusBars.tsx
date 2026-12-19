import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ProviderStatusBar } from '@/components/providers/ProviderStatusBar';
import type { AuthFileItem } from '@/types';
import {
  RECENT_REQUEST_QUOTA_BUCKETS,
  quotaStatusBarsFromRecentRequests,
  type RecentRequestQuotaBucketKey,
  type StatusBarData,
} from '@/utils/recentRequests';
import ownStyles from './AuthFileStatusBars.module.scss';

const BUCKET_LABEL_KEYS: Record<RecentRequestQuotaBucketKey, { label: string; hint: string }> = {
  general: { label: 'status_bar.bucket_general', hint: 'status_bar.bucket_general_hint' },
  gemini: { label: 'status_bar.bucket_gemini', hint: 'status_bar.bucket_gemini_hint' },
  thirdParty: {
    label: 'status_bar.bucket_third_party',
    hint: 'status_bar.bucket_third_party_hint',
  },
};

interface AuthFileStatusBarsProps {
  file: AuthFileItem;
  statusData: StatusBarData;
  styles: Record<string, string>;
}

/**
 * Recent-request status for an auth file. Antigravity credentials get one thin
 * bar per quota bucket (general, Gemini weekly, Claude/3p weekly) when the
 * backend sends the per-bucket split; every other credential keeps one bar.
 */
export function AuthFileStatusBars({ file, statusData, styles }: AuthFileStatusBarsProps) {
  const { t } = useTranslation();
  const buckets = file.recent_requests ?? file.recentRequests;
  const quotaBars = useMemo(() => quotaStatusBarsFromRecentRequests(buckets ?? []), [buckets]);
  const thinStyles = useMemo(
    () => ({
      ...styles,
      statusBar: `${styles.statusBar ?? ''} ${ownStyles.thinBar}`,
      statusBlock: `${styles.statusBlock ?? ''} ${ownStyles.thinBlock}`,
      statusRate: `${styles.statusRate ?? ''} ${ownStyles.thinRate}`,
    }),
    [styles]
  );

  if (!quotaBars) {
    return <ProviderStatusBar statusData={statusData} styles={styles} />;
  }

  return (
    <div className={ownStyles.bars}>
      {RECENT_REQUEST_QUOTA_BUCKETS.map((key) => (
        <div key={key} className={ownStyles.row}>
          <span className={ownStyles.label} title={t(BUCKET_LABEL_KEYS[key].hint)}>
            {t(BUCKET_LABEL_KEYS[key].label)}
          </span>
          <ProviderStatusBar statusData={quotaBars[key]} styles={thinStyles} />
        </div>
      ))}
    </div>
  );
}
