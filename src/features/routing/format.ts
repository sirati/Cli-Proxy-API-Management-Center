import type { TFunction } from 'i18next';
import type { RoutingSettings } from '@/types/routing';

export function formatRoutingDuration(t: TFunction, seconds: number): string {
  if (seconds < 60) return t('routing.duration_seconds', { count: Math.max(1, seconds) });
  if (seconds < 3600) return t('routing.duration_minutes', { count: Math.ceil(seconds / 60) });
  return t('routing.duration_hours', { count: Math.ceil(seconds / 3600) });
}

export function formatResetCountdown(isoTime: string | undefined, nowMs: number): string | null {
  if (!isoTime) return null;
  const targetMs = Date.parse(isoTime);
  if (!Number.isFinite(targetMs)) return null;
  const diffSec = Math.max(0, Math.round((targetMs - nowMs) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const totalMin = Math.floor(diffSec / 60);
  if (totalMin < 60) return `${totalMin}m`;
  const totalHrs = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalHrs < 48) {
    return remMin > 0 ? `${totalHrs}h ${remMin}m` : `${totalHrs}h`;
  }
  const days = Math.floor(totalHrs / 24);
  const remHrs = totalHrs % 24;
  return remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
}

export const SETTING_LABEL_KEYS: Record<keyof RoutingSettings, string> = {
  strategy: 'routing.strategy_label',
  claudeWeeklyResetFirst: 'routing.weekly_scheduler_label',
  sessionAffinity: 'routing.affinity_label',
  sessionAffinityTTL: 'routing.affinity_ttl_label',
  sessionAffinitySubagents: 'routing.affinity_subagents_label',
  sessionAffinityRebindOn: 'routing.affinity_rebind_label',
  requestRetry: 'routing.request_retry',
  maxRetryCredentials: 'routing.max_retry_credentials',
};

export function formatSettingValue(
  t: TFunction,
  field: keyof RoutingSettings,
  value: RoutingSettings[keyof RoutingSettings]
): string {
  if (field === 'strategy') return t(`routing.strategy_${String(value).replace(/-/g, '_')}`);
  if (field === 'sessionAffinityRebindOn') return t(`routing.rebind_${String(value)}`);
  if (typeof value === 'boolean') return t(value ? 'routing.value_on' : 'routing.value_off');
  if (field === 'maxRetryCredentials' && value === 0) return t('routing.unlimited');
  return String(value);
}

export function formatWeightValue(t: TFunction, value: number | null): string {
  return value === null ? t('routing.value_default') : String(value);
}
