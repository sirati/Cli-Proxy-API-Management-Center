import { ProviderArtwork } from '@/components/common/ProviderArtwork';
import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { IconEllipsis, IconGripVertical, IconLock } from '@/components/ui/icons';
import { PROVIDER_LOGOS } from '@/features/providers/brandLogos';
import type { ProviderBrand } from '@/features/providers/types';
import { getAuthFileIcon } from '@/features/authFiles/constants';
import type { ResolvedTheme } from '@/types';
import type { RouteMember, RoutingMember, RoutingStrategy } from '@/types/routing';
import { formatResetCountdown, formatRoutingDuration } from '../format';
import styles from './MemberCard.module.scss';

const FAMILY_BRANDS: Record<string, ProviderBrand> = {
  gemini: 'gemini',
  interactions: 'interactions',
  codex: 'codex',
  meta: 'meta',
  xai: 'xai',
  claude: 'claude',
  vertex: 'vertex',
  'openai-compatibility': 'openaiCompatibility',
};

function memberIcon(member: RoutingMember, theme: ResolvedTheme): string | null {
  if (member.kind === 'credential') return getAuthFileIcon(member.family, theme);
  const logo = PROVIDER_LOGOS[FAMILY_BRANDS[member.family]];
  if (!logo) return null;
  return theme === 'dark' && logo.darkSrc ? logo.darkSrc : logo.src;
}

export interface MemberCardProps {
  member: RoutingMember;
  route: RouteMember | undefined;
  strategy: RoutingStrategy;
  weights: readonly (number | null)[];
  cooldownSeconds: number;
  nowMs?: number;
  theme: ResolvedTheme;
  canMoveUp: boolean;
  canMoveDown: boolean;
  dragging: boolean;
  onDragStart: (key: string) => void;
  onDragEnd: () => void;
  onStep: (key: string, direction: 'up' | 'down') => void;
  onEditWeights: (key: string) => void;
}

export function MemberCard({
  member,
  route,
  strategy,
  weights,
  cooldownSeconds,
  nowMs = 0,
  theme,
  canMoveUp,
  canMoveDown,
  dragging,
  onDragStart,
  onDragEnd,
  onStep,
  onEditWeights,
}: MemberCardProps) {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const icon = memberIcon(member, theme);
  const state = route?.state;
  const live = route?.live;
  const statusDetail = route?.statusDetail;

  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuOpen]);

  const closeMenu = (restoreFocus: boolean) => {
    setMenuOpen(false);
    if (restoreFocus) menuButtonRef.current?.focus();
  };

  const runMenuAction = (action: () => void) => {
    closeMenu(true);
    action();
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []
    );
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'ArrowDown' ? index + 1 : index - 1;
    items[(next + items.length) % items.length]?.focus();
  };

  const handleHandleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowUp' && canMoveUp) {
      event.preventDefault();
      onStep(member.key, 'up');
    } else if (event.key === 'ArrowDown' && canMoveDown) {
      event.preventDefault();
      onStep(member.key, 'down');
    }
  };

  const handleDragStart = (event: DragEvent<HTMLDivElement>) => {
    if (member.locked) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', member.key);
    onDragStart(member.key);
  };

  const kindLabel =
    member.kind === 'credential'
      ? t('routing.kind_oauth')
      : member.kind === 'compat'
        ? t('routing.kind_compat_keys', { count: member.keyCount })
        : t('routing.kind_api_key');

  // Disabled is configuration, reliable for every member. Cooldown and availability are runtime
  // state CPA exposes only for credentials (unless live runtime status matched this member).
  const showNoRuntimeState = member.kind !== 'credential' && !member.disabled && !statusDetail;

  const liveRetrySeconds =
    live?.retry_at && nowMs > 0 && Number.isFinite(Date.parse(live.retry_at))
      ? Math.max(0, Math.ceil((Date.parse(live.retry_at) - nowMs) / 1000))
      : (live?.retry_after_seconds ?? cooldownSeconds);

  const activeSessions = live?.active_sessions ?? statusDetail?.active_sessions ?? 0;

  let chip: string | null = null;
  let chipTone: 'default' | 'next' | 'cohort' | 'warn' | 'danger' = 'default';

  if (state === 'next') {
    chip =
      live?.quota?.score !== undefined
        ? t('routing.live_state_next_score', { score: live.quota.score.toFixed(2) })
        : t('routing.live_state_next');
    chipTone = 'next';
  } else if (state === 'cohort') {
    chip =
      live?.quota?.score !== undefined
        ? t('routing.live_state_cohort_score', {
            rank: live.rank ?? 2,
            score: live.quota.score.toFixed(2),
          })
        : t('routing.live_state_cohort_rank', { rank: live?.rank ?? 2 });
    chipTone = 'cohort';
  } else if (state === 'deferred_cohort') {
    const delta = live?.quota?.weekly_delta_hours;
    chip =
      delta !== undefined
        ? t('routing.live_state_deferred_delta', { hours: delta.toFixed(1) })
        : t('routing.live_state_deferred');
  } else if (state === 'open_weekly') {
    chip = t('routing.live_state_open_weekly');
  } else if (state === 'fable_reserved') {
    chip = t('routing.live_state_fable_reserved');
    chipTone = 'warn';
  } else if (state === 'free_tier_deferred') {
    chip = t('routing.live_state_free_tier_deferred');
  } else if (state === 'disabled') {
    chip = t('routing.state_disabled');
  } else if (state === 'cooling') {
    chip = t('routing.state_cooling', { time: formatRoutingDuration(t, liveRetrySeconds) });
    chipTone = 'warn';
  } else if (state === 'outage_backoff') {
    const backoffLeft = statusDetail?.outage_backoff_until
      ? formatResetCountdown(statusDetail.outage_backoff_until, nowMs)
      : liveRetrySeconds > 0
        ? formatRoutingDuration(t, liveRetrySeconds)
        : null;
    chip = backoffLeft
      ? t('routing.live_state_outage_time', { time: backoffLeft })
      : t('routing.live_state_outage');
    chipTone = 'warn';
  } else if (state === 'quarantined') {
    const qLeft = statusDetail?.quarantined_until
      ? formatResetCountdown(statusDetail.quarantined_until, nowMs)
      : liveRetrySeconds > 0
        ? formatRoutingDuration(t, liveRetrySeconds)
        : null;
    chip = qLeft
      ? t('routing.live_state_quarantined_time', { time: qLeft })
      : t('routing.live_state_quarantined');
    chipTone = 'danger';
  } else if (state === 'credit_gate') {
    chip = t('routing.live_state_credit_gate');
    chipTone = 'warn';
  } else if (state === 'exhausted') {
    chip =
      liveRetrySeconds > 0
        ? t('routing.live_state_exhausted_time', { time: formatRoutingDuration(t, liveRetrySeconds) })
        : t('routing.live_state_exhausted');
    chipTone = 'danger';
  } else if (state === 'routing_stopped') {
    chip = t('routing.live_state_routing_stopped');
  } else if (state === 'subscription_lapsed') {
    chip = t('routing.live_state_lapsed');
    chipTone = 'danger';
  } else if (state === 'blocked') {
    chip = t('routing.state_blocked');
  } else if (state === 'unknown') {
    chip = t('routing.state_unknown');
  } else if (state === 'excluded') {
    chip = t('routing.state_excluded');
  }

  const singleWeight = member.weights.length === 1 ? weights[0] : null;
  const showWeight =
    strategy === 'weighted-round-robin' &&
    singleWeight !== null &&
    singleWeight !== undefined &&
    state !== 'excluded';
  const muted =
    state === 'disabled' ||
    state === 'ineligible' ||
    state === 'deferred_cohort' ||
    state === 'free_tier_deferred' ||
    state === 'routing_stopped';

  const isServingHighlight =
    state === 'next' || (route?.share !== null && route?.share !== undefined);

  const className = [
    styles.card,
    isServingHighlight ? styles.serving : '',
    muted ? styles.muted : '',
    dragging ? styles.dragging : '',
    member.locked ? styles.locked : '',
  ]
    .filter(Boolean)
    .join(' ');

  const liveTooltipLines: string[] = [];
  if (live?.reason) liveTooltipLines.push(live.reason);
  if (live?.quota) {
    const q = live.quota;
    if (q.score !== undefined && q.u_deadline !== undefined && q.m_5h !== undefined) {
      liveTooltipLines.push(
        `score ${q.score.toFixed(3)} = uDeadline ${q.u_deadline.toFixed(3)} × m5h ${q.m_5h.toFixed(3)}`
      );
    }
    if (q.weekly_running && q.weekly_remaining !== undefined) {
      const wr = formatResetCountdown(q.weekly_reset_at, nowMs);
      liveTooltipLines.push(
        `Weekly: ${Math.round(q.weekly_remaining * 100)}% left${wr ? ` (resets in ${wr})` : ''}`
      );
    }
    if (q.has_five_hour && q.five_hour_running && q.five_hour_remaining !== undefined) {
      const fr = formatResetCountdown(q.five_hour_reset_at, nowMs);
      const rho = q.pacing_rho !== undefined ? `, rho ${q.pacing_rho.toFixed(2)}` : '';
      const burn =
        q.burn_rate_per_hour !== undefined ? `, burn ${Math.round(q.burn_rate_per_hour * 100)}%/h` : '';
      liveTooltipLines.push(
        `5h: ${Math.round(q.five_hour_remaining * 100)}% left${fr ? ` (${fr})` : ''}${burn}${rho}`
      );
    }
  }
  if (activeSessions > 0) {
    liveTooltipLines.push(t('routing.live_sticky_count', { count: activeSessions }));
  }

  const tooltip = [
    member.name,
    member.detail,
    state === 'ineligible' ? t('routing.state_ineligible') : '',
    showNoRuntimeState ? t('routing.no_runtime_state') : '',
    ...liveTooltipLines,
  ]
    .filter(Boolean)
    .join('\n');

  const chipClassName = [
    styles.chip,
    chipTone !== 'default' ? styles[`chip_${chipTone}`] : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={rootRef}
      className={className}
      draggable={!member.locked}
      onDragStart={handleDragStart}
      onDragEnd={onDragEnd}
      title={tooltip}
      data-member-key={member.key}
      data-state={state}
    >
      {member.locked ? (
        <span
          className={styles.handle}
          role="img"
          aria-label={t('routing.locked')}
          title={t('routing.locked')}
        >
          <IconLock size={13} />
        </span>
      ) : (
        <button
          type="button"
          className={styles.handle}
          aria-label={t('routing.drag_handle', { name: member.name })}
          onKeyDown={handleHandleKeyDown}
        >
          <IconGripVertical size={14} />
        </button>
      )}

      <span className={styles.icon} aria-hidden="true">
        <ProviderArtwork
          provider={member.kind === 'credential' ? member.family : undefined}
          src={icon}
        >
          <span>{member.name.charAt(0).toUpperCase()}</span>
        </ProviderArtwork>
      </span>

      <span className={styles.body}>
        <span className={styles.name}>{member.name}</span>
        <span className={styles.kind}>
          {kindLabel}
          {showWeight ? (
            <span className={styles.weight}>
              {' · '}
              {t('routing.weight_badge', { weight: singleWeight })}
            </span>
          ) : null}
        </span>
      </span>

      {route?.share !== null && route?.share !== undefined ? (
        <span className={styles.share}>{t('routing.share', { share: route.share })}</span>
      ) : null}
      {activeSessions > 0 ? (
        <span className={styles.stickyChip}>
          {t('routing.live_sticky_short', { count: activeSessions })}
        </span>
      ) : null}
      {chip ? <span className={chipClassName}>{chip}</span> : null}

      <span className={styles.menuWrap}>
        <button
          ref={menuButtonRef}
          type="button"
          className={styles.menuButton}
          aria-label={t('routing.member_actions', { name: member.name })}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? menuId : undefined}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <IconEllipsis size={16} />
        </button>
        {menuOpen ? (
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            className={styles.menu}
            onKeyDown={handleMenuKeyDown}
          >
            {member.locked ? <p className={styles.menuNote}>{t('routing.locked')}</p> : null}
            <button
              type="button"
              role="menuitem"
              disabled={member.locked || !canMoveUp}
              onClick={() => runMenuAction(() => onStep(member.key, 'up'))}
            >
              {t('routing.move_up')}
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={member.locked || !canMoveDown}
              onClick={() => runMenuAction(() => onStep(member.key, 'down'))}
            >
              {t('routing.move_down')}
            </button>
            {member.weights.length > 0 ? (
              <button
                type="button"
                role="menuitem"
                disabled={member.locked}
                onClick={() => runMenuAction(() => onEditWeights(member.key))}
              >
                {t('routing.edit_weight')}
              </button>
            ) : null}
          </div>
        ) : null}
      </span>
    </div>
  );
}
