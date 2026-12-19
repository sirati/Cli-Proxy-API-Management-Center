import { useCallback, useState } from 'react';
import type { TFunction } from 'i18next';
import { authFilesApi } from '@/services/api/authFiles';
import { apiClient } from '@/services/api/client';
import type { AuthFileItem, NotificationType, UseOncePlanStep } from '@/types';
import { getAuthFileRefreshKey } from '@/features/authFiles/manualRefresh';

type Options = {
  files: AuthFileItem[];
  reload: () => Promise<void>;
  showNotification: (message: string, type: NotificationType) => void;
  t: TFunction;
};

const authIndexOf = (file: AuthFileItem) => String(file.authIndex ?? '').trim() || undefined;

/** Use-once dialog target, plan writes and the Codex credit toggle for the auth-files page. */
export function useUseOncePlanActions({ files, reload, showNotification, t }: Options) {
  const [target, setTarget] = useState<{ key: string; revision: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [creditUpdating, setCreditUpdating] = useState<Record<string, boolean>>({});

  const planFile =
    target && target.revision === apiClient.getConnectionRevision()
      ? (files.find((file) => getAuthFileRefreshKey(file) === target.key) ?? null)
      : null;

  const openPlan = useCallback((file: AuthFileItem) => {
    setTarget({ key: getAuthFileRefreshKey(file), revision: apiClient.getConnectionRevision() });
  }, []);

  const closePlan = useCallback(() => setTarget(null), []);

  const startPlan = useCallback(
    async (file: AuthFileItem, steps: UseOncePlanStep[]) => {
      setBusy(true);
      try {
        await authFilesApi.startUseOnce(file.name, undefined, authIndexOf(file), steps);
        showNotification(t('auth_files.use_once_started', { name: file.name }), 'success');
        setTarget(null);
        await reload();
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : '';
        showNotification(`${t('notification.update_failed')}: ${message}`, 'error');
      } finally {
        setBusy(false);
      }
    },
    [reload, showNotification, t]
  );

  const cancelPlan = useCallback(
    async (file: AuthFileItem) => {
      setBusy(true);
      try {
        await authFilesApi.cancelUseOnce(file.name, authIndexOf(file));
        showNotification(t('auth_files.use_once_cancelled', { name: file.name }), 'success');
        setTarget(null);
        await reload();
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : '';
        showNotification(`${t('notification.update_failed')}: ${message}`, 'error');
      } finally {
        setBusy(false);
      }
    },
    [reload, showNotification, t]
  );

  const toggleCreditUsage = useCallback(
    async (file: AuthFileItem, allow: boolean) => {
      const key = getAuthFileRefreshKey(file);
      setCreditUpdating((prev) => ({ ...prev, [key]: true }));
      try {
        await authFilesApi.setCreditUsage(file.name, allow, authIndexOf(file));
        showNotification(
          t(allow ? 'auth_files.credit_usage_allowed' : 'auth_files.credit_usage_blocked', {
            name: file.name,
          }),
          'success'
        );
        await reload();
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : '';
        showNotification(`${t('notification.update_failed')}: ${message}`, 'error');
      } finally {
        setCreditUpdating((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
    },
    [reload, showNotification, t]
  );

  return {
    planFile,
    planBusy: busy,
    creditUpdating,
    openPlan,
    closePlan,
    startPlan,
    cancelPlan,
    toggleCreditUsage,
  };
}
