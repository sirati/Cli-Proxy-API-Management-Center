import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { InfoTip } from '@/components/ui/Tooltip';
import { harnessesApi, type HarnessStatus } from '@/services/api';
import { useAuthStore } from '@/stores';
import styles from './HarnessStatusPanel.module.scss';

type Tone = 'success' | 'warning' | 'muted';

function harnessTone(h: HarnessStatus): Tone {
  if (h.runnable) return 'success';
  return h.features.length > 0 ? 'warning' : 'muted';
}

/**
 * Shows whether the Codex CLI and the sandboxed Antigravity CLI resolve where
 * the proxy runs, and which configured features would start them.
 */
export function HarnessStatusPanel() {
  const { t } = useTranslation();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const [harnesses, setHarnesses] = useState<HarnessStatus[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setHarnesses(await harnessesApi.list());
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (connectionStatus === 'connected') void load();
  }, [connectionStatus, load]);

  return (
    <section className={styles.panel} data-reveal>
      <header>
        <h2>{t('system_info.harness_title')}</h2>
        <InfoTip content={t('system_info.harness_desc')} label={t('system_info.harness_title')} />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void load()}
          loading={loading}
          disabled={connectionStatus !== 'connected'}
        >
          {t('system_info.harness_refresh')}
        </Button>
      </header>
      {failed && <p className={styles.note}>{t('system_info.harness_unsupported')}</p>}
      <ul>
        {(harnesses ?? []).map((h) => {
          const tone = harnessTone(h);
          return (
            <li key={h.name} data-tone={tone}>
              <div className={styles.row}>
                <strong>{t(`system_info.harness_name_${h.name}`, { defaultValue: h.name })}</strong>
                <span className={styles.badge} data-tone={tone}>
                  {h.available
                    ? t('system_info.harness_found')
                    : t('system_info.harness_missing')}
                </span>
              </div>
              <code title={h.path || h.command}>{h.path || h.command}</code>
              {h.sandboxed !== null && (
                <span className={styles.detail}>
                  {h.sandboxed
                    ? t('system_info.harness_sandboxed')
                    : t('system_info.harness_unsandboxed')}
                </span>
              )}
              <span className={styles.detail}>
                {h.features.length > 0
                  ? t('system_info.harness_used_by', { features: h.features.join(', ') })
                  : t('system_info.harness_unused')}
              </span>
              {!h.runnable && h.error && <span className={styles.error}>{h.error}</span>}
            </li>
          );
        })}
      </ul>
      <p className={styles.note}>{t('system_info.harness_agy_sandbox_note')}</p>
    </section>
  );
}
