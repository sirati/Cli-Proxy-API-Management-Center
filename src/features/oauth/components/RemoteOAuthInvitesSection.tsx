import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  oauthApi,
  type RemoteOAuthInvite,
  type RemoteOAuthRuntimeStatus,
} from '@/services/api/oauth';
import { formatDateTimeValue } from '@/utils/format';
import { CopyButton } from './CopyButton';
import { RemoteOAuthSetupLinks } from './RemoteOAuthSetupLinks';
import styles from './RemoteOAuthInvitesSection.module.scss';

export interface RemoteOAuthProviderOption {
  id: string;
  label: string;
  domain?: string;
  icon: string;
}

export interface RemoteOAuthInvitesSectionProps {
  providers: RemoteOAuthProviderOption[];
  refreshToken: number;
  onStartForProvider: (provider: RemoteOAuthProviderOption) => void;
  onInspectInvite: (invite: RemoteOAuthInvite) => void;
}

export function RemoteOAuthInvitesSection({
  providers,
  refreshToken,
  onStartForProvider,
  onInspectInvite,
}: RemoteOAuthInvitesSectionProps) {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<RemoteOAuthRuntimeStatus | null>(null);
  const [invites, setInvites] = useState<RemoteOAuthInvite[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [revokingId, setRevokingId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedId && providers.length > 0) {
      setSelectedId(providers[0].id);
    }
  }, [providers, selectedId]);

  const loadInvites = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await oauthApi.listRemoteInvites(signal);
      if (signal?.aborted) return;
      setStatus(res.status);
      setInvites(Array.isArray(res.invites) ? res.invites : []);
    } catch {
      // Older backends without remote OAuth endpoints simply hide the section.
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadInvites(controller.signal);
    return () => controller.abort();
  }, [loadInvites, refreshToken]);

  const hasLiveInvite = invites.some((inv) => inv.status === 'pending' || inv.status === 'active');
  const waitingForSetup = Boolean(status?.enabled && !status.ready);

  useEffect(() => {
    if (!hasLiveInvite && !waitingForSetup) return;
    const intervalMs = waitingForSetup ? 5000 : 10000;
    const timer = window.setInterval(() => void loadInvites(), intervalMs);
    return () => window.clearInterval(timer);
  }, [hasLiveInvite, waitingForSetup, loadInvites]);

  const handleRevoke = async (id: string) => {
    setRevokingId(id);
    try {
      await oauthApi.cancelRemoteInvite(id);
      await loadInvites();
    } finally {
      setRevokingId(null);
    }
  };

  if (!status) {
    return null;
  }

  const selectedProvider = providers.find((p) => p.id === selectedId) ?? providers[0];

  const statusTone = status.ready ? 'ready' : status.enabled ? 'warn' : 'off';
  const statusLabel = status.ready
    ? status.public_base_url || t('auth_login.remote_oauth_funnel_ready')
    : status.cert_provisioning
      ? t('auth_login.remote_oauth_cert_provisioning_title')
      : status.enabled
        ? t('auth_login.remote_oauth_setup_needed')
        : t('auth_login.remote_oauth_disabled_badge');

  const noticeText = status.cert_provisioning
    ? t('auth_login.remote_oauth_cert_provisioning_detail', {
        host: status.dns_name || status.public_base_url || status.listen,
      })
    : status.cert_error || status.funnel_error || status.listener_error || '';

  return (
    <section className={styles.panel} aria-label={t('auth_login.remote_oauth_section_title')}>
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <h2 className={styles.title}>{t('auth_login.remote_oauth_section_title')}</h2>
          <p className={styles.subtitle}>{t('auth_login.remote_oauth_section_subtitle')}</p>
        </div>
        <span className={styles.pill} data-tone={statusTone}>
          {statusLabel}
        </span>
      </div>

      {status.enabled && !status.ready && noticeText && (
        <div className={styles.notice}>
          <div>{noticeText}</div>
          <RemoteOAuthSetupLinks
            status={status}
            copyLabel={t('auth_login.remote_oauth_copy_link')}
          />
        </div>
      )}

      {status.enabled && selectedProvider && (
        <div className={styles.quickRow}>
          <select
            className={styles.select}
            value={selectedProvider.id}
            onChange={(e) => setSelectedId(e.target.value)}
            aria-label={t('auth_login.remote_oauth_provider_select')}
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={styles.btnPrimary}
            onClick={() => onStartForProvider(selectedProvider)}
          >
            {t('auth_login.remote_oauth_create_button')}
          </button>
        </div>
      )}

      {invites.length > 0 && (
        <div className={styles.list}>
          {invites.map((inv) => {
            const live = inv.status === 'pending' || inv.status === 'active';
            return (
              <div key={inv.id} className={styles.row}>
                <div className={styles.rowInfo}>
                  <div className={styles.rowTitle}>
                    <span>{inv.provider_label || inv.provider}</span>
                    <span className={styles.badge}>
                      {inv.mode === 'relogin'
                        ? t('auth_login.remote_oauth_mode_relogin')
                        : t('auth_login.remote_oauth_mode_create')}
                    </span>
                    <span className={styles.badge} data-status={inv.status}>
                      {t(`auth_login.remote_oauth_state_${inv.status}`)}
                    </span>
                  </div>
                  <div className={styles.rowMeta}>
                    {inv.target_hint && <span>{inv.target_hint}</span>}
                    {inv.note && <span>{inv.note}</span>}
                    {live && inv.code && (
                      <span className={styles.codeInline}>
                        {t('auth_login.remote_oauth_code_short', { code: inv.code })}
                      </span>
                    )}
                    <span>
                      {t('auth_login.remote_oauth_expires_at', {
                        time: formatDateTimeValue(inv.expires_at, i18n.language),
                      })}
                    </span>
                  </div>
                </div>
                <div className={styles.rowActions}>
                  {live && inv.url && (
                    <CopyButton value={inv.url} label={t('auth_login.remote_oauth_copy_link')} />
                  )}
                  {live && inv.code && (
                    <CopyButton value={inv.code} label={t('auth_login.remote_oauth_copy_code')} />
                  )}
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={() => onInspectInvite(inv)}
                  >
                    {t('auth_login.remote_oauth_inspect')}
                  </button>
                  {live && (
                    <button
                      type="button"
                      className={styles.btnDanger}
                      disabled={revokingId === inv.id}
                      onClick={() => void handleRevoke(inv.id)}
                    >
                      {t('auth_login.remote_oauth_revoke')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
