/**
 * Antigravity quota body: what the proxy last saw the official client fetch.
 * Credits and tier, the summary groups, then the per-model quota, with the
 * time Antigravity asked: once when every part agrees, else per part.
 */

import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { AntigravityQuotaCredits, AntigravityQuotaState } from '@/types';
import { QuotaMeter } from '../../components/QuotaMeter';
import { collectQuotaRowInstants, pickUrgentRowId } from '../../resetSchedule';
import type { QuotaBodyProps } from '../../types';
import { getNextAntigravityCountdownUpdateDelay } from './countdown';
import { hasAntigravityRelayData } from './data';
import {
  resolveAntigravityBucketLabelKey,
  resolveAntigravityGroupLabelKey,
  resolveAntigravityGroupModels,
  resolveAntigravityTierPlan,
  shouldShowAntigravityQuotaAvailable,
} from './labels';
import { formatQueriedAtTime } from './queriedAt';

const formatAntigravityDuration = (t: TFunction, deltaMs: number): string => {
  const totalMinutes = Math.max(1, Math.ceil(deltaMs / 60000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return t('antigravity_quota.duration_day_hour', {
      days,
      hours,
    });
  }
  if (hours > 0) {
    return t('antigravity_quota.duration_hour_minute', {
      hours,
      minutes,
    });
  }
  if (minutes > 0) {
    return t('antigravity_quota.duration_minute', {
      minutes,
    });
  }
  return t('antigravity_quota.duration_less_than_minute');
};

const formatAntigravityResetLabel = (
  resetTime: string | null | undefined,
  t: TFunction,
  nowMs: number
): string => {
  if (!resetTime) return '-';
  const resetMs = new Date(resetTime).getTime();
  if (Number.isNaN(resetMs)) return '-';
  const deltaMs = resetMs - nowMs;
  if (deltaMs <= 0) return t('antigravity_quota.refresh_available');
  return t('antigravity_quota.refreshes_in', {
    duration: formatAntigravityDuration(t, deltaMs),
  });
};

const translateAntigravityQuotaLabel = (value: string, key: string | null, t: TFunction) =>
  key ? t(`antigravity_quota.${key}`) : value;

const translateAntigravityQuotaDescription = (
  value: string | undefined,
  t: TFunction
): string | undefined => {
  if (!value) return undefined;
  const modelsMatch = value.match(/^models within this group:\s*(.+)$/i);
  if (modelsMatch) {
    return t('antigravity_quota.group_models_description', {
      models: modelsMatch[1].trim(),
    });
  }
  return value;
};

const getAntigravityPlanLabel = (tier: string | null, t: TFunction): string | null => {
  const plan = resolveAntigravityTierPlan(tier);
  if (plan === 'free') return t('antigravity_subscription.plan_free');
  if (plan === 'pro') return t('antigravity_subscription.plan_pro');
  if (plan === 'ultra') return t('antigravity_subscription.plan_ultra');
  if (plan === 'ultra-lite') return t('antigravity_subscription.plan_ultra_lite');
  return tier;
};

const toPercent = (fraction: number | null): number | null =>
  fraction === null ? null : Math.max(0, Math.min(1, fraction)) * 100;

const hasCreditsRow = (credits: AntigravityQuotaCredits | null | undefined, t: TFunction) =>
  Boolean(credits && (getAntigravityPlanLabel(credits.tier, t) || credits.availableCredits));

type AskedAtProps = {
  time: string;
  label: 'antigravity_quota.asked_at' | 'antigravity_quota.summary_asked_at';
  classes: QuotaBodyProps<AntigravityQuotaState>['classes'];
  t: TFunction;
};

/** When the Antigravity client asked; the proxy only copied the answer. */
function AskedAt({ time, label, classes, t }: AskedAtProps) {
  return (
    <span className={classes.quotaAsOf} title={t('antigravity_quota.asked_at_hint')}>
      {t(label, { time })}
    </span>
  );
}

function CreditsRow({
  credits,
  time,
  classes,
  t,
}: {
  credits: AntigravityQuotaCredits;
  /** Null when one shared time covers every part. */
  time: string | null;
  classes: QuotaBodyProps<AntigravityQuotaState>['classes'];
  t: TFunction;
}) {
  const planLabel = getAntigravityPlanLabel(credits.tier, t);
  const plan = resolveAntigravityTierPlan(credits.tier);
  const isPremiumPlan = plan === 'ultra' || plan === 'ultra-lite';

  return (
    <div className={classes.codexPlan}>
      {planLabel && (
        <span className={classes.codexPlanItem}>
          <span className={classes.codexPlanLabel}>{t('antigravity_quota.plan_label')}</span>
          <span className={isPremiumPlan ? classes.premiumPlanValue : classes.codexPlanValue}>
            {planLabel}
          </span>
        </span>
      )}
      {credits.availableCredits && (
        <span className={classes.codexPlanItem}>
          <span className={classes.codexPlanLabel}>{t('antigravity_quota.credits_label')}</span>
          <span className={classes.codexPlanValue}>{credits.availableCredits}</span>
        </span>
      )}
      {time && <AskedAt time={time} label="antigravity_quota.asked_at" classes={classes} t={t} />}
    </div>
  );
}

export function AntigravityQuotaBody({ quota, classes }: QuotaBodyProps<AntigravityQuotaState>) {
  const { t } = useTranslation();
  const groups = useMemo(() => quota.groups ?? [], [quota.groups]);
  const models = useMemo(() => quota.models ?? [], [quota.models]);
  const resetTimestamps = useMemo(
    () =>
      [
        ...groups.flatMap((group) => group.buckets.map((bucket) => bucket.resetAtMs)),
        ...models.map((model) => model.resetAtMs),
      ].filter((ms): ms is number => typeof ms === 'number' && Number.isFinite(ms)),
    [groups, models]
  );
  // The first render shows the right text; the effect then wakes on minute boundaries.
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const updateCountdown = () => {
      const currentNowMs = Date.now();
      setNowMs(currentNowMs);
      const delay = getNextAntigravityCountdownUpdateDelay(resetTimestamps, currentNowMs);
      if (delay !== null) {
        timeoutId = setTimeout(updateCountdown, delay);
      }
    };

    updateCountdown();
    return () => {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    };
  }, [resetTimestamps]);

  // Ranked against the same clock as the countdown, so the final-hour warning
  // and the countdown always agree.
  const soonestRowId = useMemo(
    () => pickUrgentRowId(collectQuotaRowInstants('antigravity', quota), nowMs),
    [quota, nowMs]
  );

  if (!hasAntigravityRelayData(quota)) {
    return <div className={classes.quotaMessage}>{t('antigravity_quota.relay_empty')}</div>;
  }

  const credits = hasCreditsRow(quota.credits, t) ? quota.credits : null;
  const creditsTime = formatQueriedAtTime(credits?.queriedAt);
  const summaryTime = formatQueriedAtTime(quota.summaryQueriedAt);
  const modelsTime = formatQueriedAtTime(quota.modelsQueriedAt);
  const times = [creditsTime, summaryTime, modelsTime].filter(
    (time): time is string => time !== null
  );
  const sharedTime = times.length > 0 && times.every((time) => time === times[0]) ? times[0] : null;

  return (
    <>
      {sharedTime && (
        <div>
          <AskedAt time={sharedTime} label="antigravity_quota.asked_at" classes={classes} t={t} />
        </div>
      )}
      {credits && (
        <CreditsRow
          credits={credits}
          time={sharedTime ? null : creditsTime}
          classes={classes}
          t={t}
        />
      )}

      {summaryTime && !sharedTime && (
        <div>
          <AskedAt
            time={summaryTime}
            label="antigravity_quota.summary_asked_at"
            classes={classes}
            t={t}
          />
        </div>
      )}
      {summaryTime && groups.length === 0 && (
        <div className={classes.quotaMessage}>{t('antigravity_quota.empty_models')}</div>
      )}
      {groups.map((group) => {
        const groupLabel = translateAntigravityQuotaLabel(
          group.label,
          resolveAntigravityGroupLabelKey(group.label),
          t
        );
        const groupModels = resolveAntigravityGroupModels(group.label, group.description);
        const groupDescription = groupModels
          ? t('antigravity_quota.group_models_description', {
              models: groupModels.join(', '),
            })
          : translateAntigravityQuotaDescription(group.description, t);

        return (
          <div key={group.id} className={classes.antigravityQuotaGroup}>
            <div className={classes.antigravityQuotaGroupHeader}>
              <span className={classes.antigravityQuotaGroupTitle}>{groupLabel}</span>
              {groupDescription && (
                <span className={classes.antigravityQuotaGroupDescription}>{groupDescription}</span>
              )}
            </div>
            {group.buckets.map((bucket, index) => {
              const percent = toPercent(bucket.remainingFraction);
              const percentLabel =
                percent === null
                  ? (bucket.remainingAmount ?? '-')
                  : shouldShowAntigravityQuotaAvailable(bucket, group.buckets)
                    ? t('antigravity_quota.quota_available')
                    : t('antigravity_quota.remaining_percent', {
                        percent: Math.round(percent),
                      });
              const resetLabel = formatAntigravityResetLabel(bucket.resetTime, t, nowMs);
              const bucketLabel = translateAntigravityQuotaLabel(
                bucket.label,
                resolveAntigravityBucketLabelKey(bucket.label, bucket.window),
                t
              );
              const bucketDescription = translateAntigravityQuotaDescription(bucket.description, t);

              const soon = bucket.id === soonestRowId;

              return (
                <div key={bucket.id} className={classes.quotaRow}>
                  <div className={classes.quotaRowHeader}>
                    <span className={classes.quotaModel} title={bucketDescription}>
                      {bucketLabel}
                    </span>
                    <div className={classes.quotaMeta}>
                      <span className={classes.quotaPercent}>{percentLabel}</span>
                      <span
                        className={
                          soon
                            ? `${classes.quotaReset} ${classes.quotaResetRelativeSoon}`
                            : classes.quotaReset
                        }
                        title={soon ? t('quota_management.soonest_row_hint') : undefined}
                      >
                        {resetLabel}
                      </span>
                    </div>
                  </div>
                  <QuotaMeter percent={percent} classes={classes} index={index} />
                </div>
              );
            })}
          </div>
        );
      })}

      {modelsTime && (
        <div className={classes.antigravityQuotaGroup}>
          <div className={classes.antigravityQuotaGroupHeader}>
            <span className={classes.antigravityQuotaGroupTitle}>
              {t('antigravity_quota.models_title')}
            </span>
            {!sharedTime && (
              <AskedAt
                time={modelsTime}
                label="antigravity_quota.asked_at"
                classes={classes}
                t={t}
              />
            )}
          </div>
          {models.length === 0 ? (
            <div className={classes.quotaMessage}>{t('antigravity_quota.empty_models')}</div>
          ) : (
            models.map((model, index) => {
              const percent = toPercent(model.remainingFraction);
              return (
                <div key={model.model} className={classes.quotaRow}>
                  <div className={classes.quotaRowHeader}>
                    <span className={classes.quotaModel} title={model.model}>
                      {model.displayName ?? model.model}
                    </span>
                    <div className={classes.quotaMeta}>
                      <span className={classes.quotaPercent}>
                        {percent === null
                          ? '-'
                          : t('antigravity_quota.remaining_percent', {
                              percent: Math.round(percent),
                            })}
                      </span>
                      <span className={classes.quotaReset}>
                        {formatAntigravityResetLabel(model.resetTime, t, nowMs)}
                      </span>
                    </div>
                  </div>
                  <QuotaMeter percent={percent} classes={classes} index={index} />
                </div>
              );
            })
          )}
        </div>
      )}
    </>
  );
}
