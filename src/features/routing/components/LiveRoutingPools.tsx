import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import type {
  LiveAuthSessionBindings,
  LiveRoutingMember,
  LiveRoutingPool,
  LiveRoutingSnapshot,
} from '@/types/routing';
import { formatResetCountdown, formatRoutingDuration } from '../format';
import styles from './LiveRoutingPools.module.scss';

export interface LiveRoutingPoolsProps {
  snapshot: LiveRoutingSnapshot;
  nowMs: number;
  selectedModel: string | null;
  onSelectModel: (model: string) => void;
  onReleaseAuthSessions?: (authIndex: string, authName: string) => void;
  releasingAuthIndex?: string | null;
}

const formatPct = (fraction: number | undefined): string => {
  if (fraction === undefined || !Number.isFinite(fraction)) return '—';
  return `${Math.round(fraction * 100)}%`;
};

const formatRatePerHour = (rate: number | undefined): string => {
  if (rate === undefined || !Number.isFinite(rate)) return '—';
  return `${Math.round(rate * 100)}%/h`;
};

function memberBadge(
  t: ReturnType<typeof useTranslation>['t'],
  member: LiveRoutingMember,
  nowMs: number
): { label: string; tone: 'next' | 'cohort' | 'warn' | 'danger' | 'muted' } {
  const retrySec =
    member.retry_at && Number.isFinite(Date.parse(member.retry_at))
      ? Math.max(0, Math.ceil((Date.parse(member.retry_at) - nowMs) / 1000))
      : (member.retry_after_seconds ?? 0);
  const retryText = retrySec > 0 ? formatRoutingDuration(t, retrySec) : null;

  switch (member.state) {
    case 'next':
      return { label: t('routing.live_state_next'), tone: 'next' };
    case 'cohort':
      return {
        label: t('routing.live_state_cohort_rank', { rank: member.rank ?? 2 }),
        tone: 'cohort',
      };
    case 'serving_strategy':
      return {
        label:
          member.share_percent !== undefined && member.share_percent !== null
            ? t('routing.share', { share: member.share_percent })
            : t('routing.live_state_serving'),
        tone: 'next',
      };
    case 'deferred_cohort': {
      const delta = member.quota?.weekly_delta_hours;
      return {
        label:
          delta !== undefined
            ? t('routing.live_state_deferred_delta', { hours: delta.toFixed(1) })
            : t('routing.live_state_deferred'),
        tone: 'muted',
      };
    }
    case 'open_weekly':
      return { label: t('routing.live_state_open_weekly'), tone: 'muted' };
    case 'fable_reserved':
      return { label: t('routing.live_state_fable_reserved'), tone: 'warn' };
    case 'free_tier_deferred':
      return { label: t('routing.live_state_free_tier_deferred'), tone: 'muted' };
    case 'standby_tier':
      return { label: t('routing.live_state_standby_tier'), tone: 'muted' };
    case 'outage_backoff':
      return {
        label: retryText
          ? t('routing.live_state_outage_time', { time: retryText })
          : t('routing.live_state_outage'),
        tone: 'warn',
      };
    case 'cooling':
      return {
        label: retryText
          ? t('routing.state_cooling', { time: retryText })
          : t('routing.live_state_cooling_short'),
        tone: 'warn',
      };
    case 'exhausted':
      return {
        label: retryText
          ? t('routing.live_state_exhausted_time', { time: retryText })
          : t('routing.live_state_exhausted'),
        tone: 'danger',
      };
    case 'credit_gate':
      return { label: t('routing.live_state_credit_gate'), tone: 'warn' };
    case 'quarantined':
      return {
        label: retryText
          ? t('routing.live_state_quarantined_time', { time: retryText })
          : t('routing.live_state_quarantined'),
        tone: 'danger',
      };
    case 'routing_stopped':
      return { label: t('routing.live_state_routing_stopped'), tone: 'muted' };
    case 'subscription_lapsed':
      return { label: t('routing.live_state_lapsed'), tone: 'danger' };
    case 'weight_zero':
      return { label: t('routing.state_excluded'), tone: 'muted' };
    case 'ineligible':
      return { label: t('routing.live_state_ineligible_short'), tone: 'muted' };
    case 'disabled':
      return { label: t('routing.state_disabled'), tone: 'muted' };
    default:
      return { label: t('routing.state_blocked'), tone: 'danger' };
  }
}

function buildScoreTooltip(member: LiveRoutingMember): string {
  const q = member.quota;
  const lines: string[] = [];
  if (member.reason) lines.push(member.reason);
  if (q) {
    if (q.score !== undefined && q.u_deadline !== undefined && q.m_5h !== undefined) {
      lines.push(
        `score ${q.score.toFixed(3)} = uDeadline ${q.u_deadline.toFixed(3)} × m5h ${q.m_5h.toFixed(3)}`
      );
    }
    if (q.has_five_hour && q.burn_rate_per_hour !== undefined && q.target_rate_per_hour !== undefined) {
      lines.push(
        `5h burn ${formatRatePerHour(q.burn_rate_per_hour)} vs target ${formatRatePerHour(q.target_rate_per_hour)}` +
          (q.pacing_rho !== undefined ? ` (rho ${q.pacing_rho.toFixed(2)})` : '')
      );
    }
    if (q.unstarted_five_hour) lines.push('Unstarted 5h window (+30% organic start bonus)');
    if (q.pending_start) lines.push('Organic 5h start pending next quota poll');
    if (q.tiny_headroom_scaled) lines.push('Low 5h headroom (<8%) protection applied');
    if (q.finishing_soon_boosted) lines.push('Finishing-soon 5h boost applied');
    if (!q.has_five_hour && q.weekly_running) lines.push('No 5h limit (neutral factor 0.50)');
  }
  return lines.join('\n');
}

export function LiveRoutingPools({
  snapshot,
  nowMs,
  selectedModel,
  onSelectModel,
  onReleaseAuthSessions,
  releasingAuthIndex,
}: LiveRoutingPoolsProps) {
  const { t } = useTranslation();
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  if (snapshot.pools.length === 0) return null;

  const observedAgeSec = Number.isFinite(Date.parse(snapshot.observed_at))
    ? Math.max(0, Math.round((nowMs - Date.parse(snapshot.observed_at)) / 1000))
    : 0;

  const renderPool = (pool: LiveRoutingPool) => {
    const isPaced = pool.scheduler_mode === 'weekly_5h_paced';
    const minResetCountdown = formatResetCountdown(pool.min_weekly_reset_at, nowMs);
    const strategyLabel = isPaced
      ? t('routing.live_mode_weekly_5h')
      : t(`routing.strategy_${String(pool.fallback_strategy).replace(/-/g, '_')}`);
    const isPreviewingSample =
      Boolean(pool.sample_model) &&
      selectedModel?.toLowerCase() === pool.sample_model?.toLowerCase();

    return (
      <article key={pool.id} className={styles.poolCard} data-live-pool={pool.id}>
        <header className={styles.poolHead}>
          <div className={styles.poolTitleRow}>
            <h3 className={styles.poolTitle}>{pool.label}</h3>
            <span className={isPaced ? styles.modeBadgePaced : styles.modeBadgeFallback}>
              {strategyLabel}
            </span>
            {pool.free_tier_preferred ? (
              <span className={styles.metaChip}>{t('routing.live_free_tier_active')}</span>
            ) : null}
          </div>
          <div className={styles.poolMeta}>
            {isPaced && minResetCountdown ? (
              <span className={styles.metaText}>
                {t('routing.live_cohort_window', {
                  reset: minResetCountdown,
                  spread: snapshot.policy.weekly_cohort_max_spread_hours || 12,
                })}
              </span>
            ) : null}
            {pool.total_active_sessions > 0 ? (
              <span className={styles.stickySummary}>
                {t('routing.live_sticky_total', { count: pool.total_active_sessions })}
              </span>
            ) : null}
            {pool.sample_model ? (
              <Button
                variant="secondary"
                size="sm"
                className={styles.previewButton}
                onClick={() => onSelectModel(pool.sample_model!)}
                disabled={isPreviewingSample}
              >
                {isPreviewingSample
                  ? t('routing.live_previewing_model', { model: pool.sample_model })
                  : t('routing.live_preview_model', { model: pool.sample_model })}
              </Button>
            ) : null}
          </div>
        </header>

        <div className={styles.memberList} role="list">
          {pool.members.map((member) => {
            const badge = memberBadge(t, member, nowMs);
            const q = member.quota;
            const weeklyCountdown = formatResetCountdown(q?.weekly_reset_at, nowMs);
            const fiveCountdown = formatResetCountdown(q?.five_hour_reset_at, nowMs);
            const starterCountdown = formatResetCountdown(member.pending_five_hour_starter_at, nowMs);
            const bindings: LiveAuthSessionBindings | undefined =
              snapshot.session_affinity.by_auth_index[member.auth_index];
            const expandId = `${pool.id}:${member.auth_index || member.auth_id}`;
            const expanded = expandedKey === expandId;
            const rho = q?.pacing_rho;
            const rhoClass =
              rho !== undefined && rho > 1.05
                ? styles.rhoHot
                : rho !== undefined && rho >= 0.85
                  ? styles.rhoWarm
                  : styles.rhoCalm;

            const isMuted =
              member.state === 'disabled' ||
              member.state === 'ineligible' ||
              member.state === 'deferred_cohort' ||
              member.state === 'standby_tier' ||
              member.state === 'free_tier_deferred' ||
              member.state === 'routing_stopped' ||
              member.state === 'weight_zero';

            return (
              <div
                key={member.auth_id}
                role="listitem"
                className={[
                  styles.memberRow,
                  member.state === 'next' ? styles.memberRowNext : '',
                  isMuted ? styles.memberRowMuted : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                title={buildScoreTooltip(member)}
              >
                <div className={styles.memberMain}>
                  <span className={`${styles.stateBadge} ${styles[`tone_${badge.tone}`]}`}>
                    {badge.label}
                  </span>
                  <span className={styles.memberNameWrap}>
                    <span className={styles.memberName}>{member.auth_name}</span>
                    <span className={styles.inlineTags}>
                      {q?.free_tier ? (
                        <span className={styles.microTag}>{t('routing.live_tag_free')}</span>
                      ) : null}
                      {q?.unstarted_five_hour ? (
                        <span className={styles.microTagBoost}>
                          {t('routing.live_tag_unstarted_5h')}
                        </span>
                      ) : null}
                      {q?.pending_start ? (
                        <span className={styles.microTag}>{t('routing.live_tag_start_pending')}</span>
                      ) : null}
                      {q?.tiny_headroom_scaled ? (
                        <span className={styles.microTagWarn}>
                          {t('routing.live_tag_low_5h')}
                        </span>
                      ) : null}
                      {q?.finishing_soon_boosted ? (
                        <span className={styles.microTagBoost}>
                          {t('routing.live_tag_finishing_soon')}
                        </span>
                      ) : null}
                      {starterCountdown ? (
                        <span className={styles.microTag}>
                          {t('routing.live_tag_starter', { time: starterCountdown })}
                        </span>
                      ) : null}
                    </span>
                  </span>

                  <div className={styles.metrics}>
                    {q ? (
                      <>
                        <span className={styles.metricCell}>
                          <span className={styles.metricLabel}>{t('routing.live_col_weekly')}</span>
                          <span className={styles.metricValue}>
                            {q.weekly_running ? (
                              <>
                                {formatPct(q.weekly_remaining)}
                                {weeklyCountdown ? ` · ${weeklyCountdown}` : ''}
                              </>
                            ) : q.exhausted ? (
                              t('routing.live_state_exhausted')
                            ) : (
                              t('routing.live_unstarted')
                            )}
                          </span>
                        </span>

                        <span className={styles.metricCell}>
                          <span className={styles.metricLabel}>{t('routing.live_col_5h')}</span>
                          <span className={styles.metricValue}>
                            {!q.has_five_hour ? (
                              t('routing.live_no_5h_limit')
                            ) : q.five_hour_running ? (
                              <>
                                {formatPct(q.five_hour_remaining)}
                                {fiveCountdown ? ` · ${fiveCountdown}` : ''}
                                {q.burn_rate_per_hour !== undefined ? (
                                  <span className={styles.burnMeta}>
                                    {' · '}
                                    {formatRatePerHour(q.burn_rate_per_hour)}
                                  </span>
                                ) : null}
                                {rho !== undefined ? (
                                  <span className={rhoClass}>{` · ρ ${rho.toFixed(2)}`}</span>
                                ) : null}
                              </>
                            ) : (
                              t('routing.live_unstarted')
                            )}
                          </span>
                        </span>
                      </>
                    ) : null}

                    {q?.score !== undefined ? (
                      <span className={styles.metricCell}>
                        <span className={styles.metricLabel}>{t('routing.live_col_score')}</span>
                        <span className={styles.scoreValue}>{q.score.toFixed(2)}</span>
                      </span>
                    ) : null}

                    {member.active_sessions > 0 ? (
                      <button
                        type="button"
                        className={styles.stickyButton}
                        aria-expanded={expanded}
                        onClick={() => setExpandedKey(expanded ? null : expandId)}
                      >
                        {t('routing.live_sticky_count', { count: member.active_sessions })}
                      </button>
                    ) : (
                      <span className={styles.stickyZero}>
                        {t('routing.live_sticky_count', { count: 0 })}
                      </span>
                    )}
                  </div>
                </div>

                {expanded && bindings && bindings.sessions && bindings.sessions.length > 0 ? (
                  <div className={styles.sessionDrawer}>
                    <div className={styles.sessionDrawerHead}>
                      <span>
                        {t('routing.live_bound_sessions_heading', {
                          count: bindings.count,
                          name: member.auth_name,
                        })}
                      </span>
                      {onReleaseAuthSessions && member.auth_index ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={releasingAuthIndex === member.auth_index}
                          onClick={() => onReleaseAuthSessions(member.auth_index, member.auth_name)}
                        >
                          {t('routing.live_release_sessions')}
                        </Button>
                      ) : null}
                    </div>
                    <ul className={styles.sessionList}>
                      {bindings.sessions.map((sess) => {
                        const expiresIn = formatResetCountdown(sess.expires_at, nowMs);
                        return (
                          <li key={sess.session_id} className={styles.sessionItem}>
                            <span className={styles.sessionId}>{sess.display_id}</span>
                            {expiresIn ? (
                              <span className={styles.sessionTtl}>
                                {t('routing.live_session_expires', { time: expiresIn })}
                              </span>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </article>
    );
  };

  return (
    <section className={styles.section} aria-label={t('routing.live_section_title')}>
      <div className={styles.sectionHead}>
        <div className={styles.sectionTitleGroup}>
          <span className={styles.liveDot} aria-hidden="true" />
          <h2 className={styles.sectionTitle}>{t('routing.live_section_title')}</h2>
          <span className={styles.sectionMeta}>
            {snapshot.policy.claude_weekly_reset_first
              ? t('routing.live_summary_weekly_on')
              : t('routing.live_summary_strategy_only', {
                  strategy: t(
                    `routing.strategy_${String(snapshot.policy.strategy).replace(/-/g, '_')}`
                  ),
                })}
            {' · '}
            {t('routing.live_sticky_total', { count: snapshot.session_affinity.total_active })}
            {snapshot.outage_backoffs.length > 0
              ? ` · ${t('routing.live_outage_count', { count: snapshot.outage_backoffs.length })}`
              : ''}
          </span>
        </div>
        <span className={styles.freshness}>
          {observedAgeSec <= 2
            ? t('routing.live_just_now')
            : t('routing.live_updated_ago', { time: formatRoutingDuration(t, observedAgeSec) })}
        </span>
      </div>

      <div className={styles.poolGrid}>{snapshot.pools.map(renderPool)}</div>
    </section>
  );
}
