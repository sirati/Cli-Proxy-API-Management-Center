import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import { IconLoader2 } from '@/components/ui/icons';
import {
  oauthApi,
  type RemoteOAuthInvite,
  type RemoteOAuthRuntimeStatus,
} from '@/services/api/oauth';
import { notifyAuthFilesChanged } from '@/features/authFiles/authFilesEvents';
import { getErrorMessage } from '@/utils/helpers';
import { formatDateTimeValue } from '@/utils/format';
import { splitAuthUrl } from '../flowView';
import { maskProxyUrl } from '../loginProxy';
import { CopyButton } from './CopyButton';
import { DialogTitle } from './OAuthFlowDialog';
import { RemoteOAuthSetupLinks } from './RemoteOAuthSetupLinks';
import dialogStyles from './OAuthFlowDialog.module.scss';
import styles from './RemoteOAuthInviteModal.module.scss';

export interface RemoteOAuthInviteTarget {
  mode: 'create' | 'relogin';
  provider?: string;
  providerLabel: string;
  domain?: string;
  icon?: string;
  proxyUrl?: string;
  targetAuthId?: string;
  authIndex?: string;
  targetHint?: string;
}

export interface RemoteOAuthInviteModalProps {
  open: boolean;
  target: RemoteOAuthInviteTarget | null;
  initialInvite?: RemoteOAuthInvite | null;
  onClose: () => void;
  onCompleted?: (invite: RemoteOAuthInvite) => void;
  onChanged?: () => void;
}

const TTL_OPTIONS = [
  { seconds: 3600, labelKey: 'auth_login.remote_oauth_ttl_1h' },
  { seconds: 6 * 3600, labelKey: 'auth_login.remote_oauth_ttl_6h' },
  { seconds: 24 * 3600, labelKey: 'auth_login.remote_oauth_ttl_24h' },
  { seconds: 72 * 3600, labelKey: 'auth_login.remote_oauth_ttl_72h' },
];

const formatSixDigitDisplay = (code: string) =>
  code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;

export function RemoteOAuthInviteModal({
  open,
  target,
  initialInvite = null,
  onClose,
  onCompleted,
  onChanged,
}: RemoteOAuthInviteModalProps) {
  const { t, i18n } = useTranslation();
  const noteInputId = useId();

  const [runtimeStatus, setRuntimeStatus] = useState<RemoteOAuthRuntimeStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [invite, setInvite] = useState<RemoteOAuthInvite | null>(initialInvite);
  const [note, setNote] = useState('');
  const [ttlSeconds, setTtlSeconds] = useState(24 * 3600);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [error, setError] = useState('');
  const [copiedMessage, setCopiedMessage] = useState(false);

  const completedNotifiedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setInvite(initialInvite ?? null);
    setNote('');
    setError('');
    setCopiedMessage(false);
    completedNotifiedRef.current =
      initialInvite?.status === 'completed' ? initialInvite.id : null;
  }, [open, initialInvite, target?.provider, target?.targetAuthId]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setStatusLoading(true);
    oauthApi
      .getRemoteStatus(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setRuntimeStatus(res);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(err, t('auth_login.remote_oauth_status_error')));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setStatusLoading(false);
      });
    return () => controller.abort();
  }, [open, t]);

  const waitingForSetup = Boolean(open && runtimeStatus?.enabled && !runtimeStatus.ready);
  useEffect(() => {
    if (!waitingForSetup) return;
    let cancelled = false;
    const pollStatus = async () => {
      try {
        const res = await oauthApi.getRemoteStatus();
        if (!cancelled) {
          setRuntimeStatus(res);
        }
      } catch {
        // Keep current status until next tick.
      }
    };
    const timer = window.setInterval(() => void pollStatus(), 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [waitingForSetup]);

  const activeInviteId = invite?.id;
  const activeInviteStatus = invite?.status;

  useEffect(() => {
    if (
      !open ||
      !activeInviteId ||
      (activeInviteStatus !== 'pending' && activeInviteStatus !== 'active')
    ) {
      return;
    }
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await oauthApi.getRemoteInvite(activeInviteId);
        if (cancelled) return;
        setRuntimeStatus(res.status);
        setInvite(res.invite);
        if (res.invite.status === 'completed' && completedNotifiedRef.current !== res.invite.id) {
          completedNotifiedRef.current = res.invite.id;
          notifyAuthFilesChanged();
          onCompleted?.(res.invite);
          onChanged?.();
        }
      } catch {
        // Keep polling while open; transient network blips should not hide the link.
      }
    };
    const timer = window.setInterval(() => void poll(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, activeInviteId, activeInviteStatus, onCompleted, onChanged]);

  const handleCreate = useCallback(async () => {
    if (!target || creating) return;
    setCreating(true);
    setError('');
    try {
      const res = await oauthApi.createRemoteInvite({
        provider: target.provider,
        domain: target.domain,
        proxy_url: target.proxyUrl,
        target_auth_id: target.targetAuthId,
        auth_index: target.authIndex,
        ttl_seconds: ttlSeconds,
        note: note.trim() || undefined,
      });
      setRuntimeStatus(res.status);
      setInvite(res.invite);
      onChanged?.();
    } catch (err) {
      setError(getErrorMessage(err, t('auth_login.remote_oauth_create_error')));
    } finally {
      setCreating(false);
    }
  }, [target, creating, ttlSeconds, note, onChanged, t]);

  const handleRevoke = useCallback(async () => {
    if (!invite || revoking) return;
    setRevoking(true);
    setError('');
    try {
      const res = await oauthApi.cancelRemoteInvite(invite.id);
      setInvite(res.invite);
      onChanged?.();
    } catch (err) {
      setError(getErrorMessage(err, t('auth_login.remote_oauth_revoke_error')));
    } finally {
      setRevoking(false);
    }
  }, [invite, revoking, onChanged, t]);

  const handleCopyShareMessage = useCallback(async () => {
    if (!invite?.url || !invite?.code) return;
    const text = t('auth_login.remote_oauth_share_message', {
      url: invite.url,
      code: invite.code,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessage(true);
      window.setTimeout(() => setCopiedMessage(false), 1800);
    } catch {
      // Ignore clipboard write errors in restricted contexts.
    }
  }, [invite, t]);

  const effectiveMode = invite?.mode ?? target?.mode ?? 'create';
  const effectiveLabel = invite?.provider_label || target?.providerLabel || 'OAuth';
  const effectiveTargetHint = invite?.target_hint || target?.targetHint || target?.targetAuthId;
  const isLive = invite?.status === 'pending' || invite?.status === 'active';
  const isCompleted = invite?.status === 'completed';

  const statusBanner = (() => {
    if (statusLoading && !runtimeStatus) return null;
    if (!runtimeStatus) return null;
    if (!runtimeStatus.enabled) {
      return {
        tone: 'error' as const,
        spinning: false,
        title: t('auth_login.remote_oauth_disabled_title'),
        detail: t('auth_login.remote_oauth_disabled_hint'),
      };
    }
    if (runtimeStatus.ready) {
      return {
        tone: 'ready' as const,
        spinning: false,
        title: runtimeStatus.tailscale_funnel
          ? t('auth_login.remote_oauth_funnel_ready')
          : t('auth_login.remote_oauth_listener_ready'),
        detail: runtimeStatus.public_base_url || runtimeStatus.listen,
      };
    }
    if (runtimeStatus.cert_provisioning) {
      return {
        tone: 'warn' as const,
        spinning: true,
        title: t('auth_login.remote_oauth_cert_provisioning_title'),
        detail: t('auth_login.remote_oauth_cert_provisioning_detail', {
          host: runtimeStatus.dns_name || runtimeStatus.public_base_url || runtimeStatus.listen,
        }),
      };
    }
    if (runtimeStatus.cert_error) {
      return {
        tone: 'error' as const,
        spinning: false,
        title: t('auth_login.remote_oauth_cert_error_title'),
        detail: runtimeStatus.cert_error,
      };
    }
    return {
      tone: 'warn' as const,
      spinning: false,
      title: t('auth_login.remote_oauth_setup_needed'),
      detail:
        runtimeStatus.funnel_error ||
        runtimeStatus.listener_error ||
        t('auth_login.remote_oauth_setup_hint'),
    };
  })();

  const shareUrl = invite?.url || '';
  const urlParts = shareUrl ? splitAuthUrl(shareUrl) : null;

  const footer = isLive ? (
    <div className={dialogStyles.statusBar} data-tone={invite.last_error ? 'error' : 'waiting'}>
      <p className={dialogStyles.statusText} role="status" aria-live="polite">
        <span className={dialogStyles.statusDot} aria-hidden="true" />
        <span className={dialogStyles.statusLabel}>
          {invite.status === 'pending'
            ? t('auth_login.remote_oauth_waiting_code')
            : t('auth_login.remote_oauth_waiting_oauth', {
                attempt: Math.max(invite.attempts, 1),
              })}
        </span>
      </p>
      <button
        type="button"
        className={styles.dangerButton}
        onClick={() => void handleRevoke()}
        disabled={revoking}
      >
        {revoking ? t('common.loading') : t('auth_login.remote_oauth_revoke')}
      </button>
    </div>
  ) : undefined;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={520}
      className={dialogStyles.dialog}
      title={
        <DialogTitle
          title={
            effectiveMode === 'relogin'
              ? t('auth_login.remote_oauth_relogin_title', { provider: effectiveLabel })
              : t('auth_login.remote_oauth_title', { provider: effectiveLabel })
          }
          caption={
            effectiveTargetHint
              ? effectiveTargetHint
              : t('auth_login.remote_oauth_subtitle')
          }
          icon={target?.icon || ''}
        />
      }
      footer={footer}
    >
      <div className={dialogStyles.view}>
        {isCompleted ? (
          <div className={dialogStyles.result} role="status">
            <svg className={dialogStyles.successMark} viewBox="0 0 52 52" aria-hidden="true">
              <circle className={dialogStyles.successRing} cx="26" cy="26" r="24" />
              <path className={dialogStyles.successCheck} d="M16 27l7 7 14-15" />
            </svg>
            <div className={dialogStyles.resultTitle}>
              {t('auth_login.remote_oauth_completed_title')}
            </div>
            <p className={dialogStyles.resultHint}>
              {t('auth_login.remote_oauth_completed_hint')}
            </p>
            <div className={dialogStyles.resultActions}>
              <button type="button" className={dialogStyles.primary} onClick={onClose}>
                {t('siwc.done')}
              </button>
            </div>
          </div>
        ) : invite ? (
          <div className={styles.stack}>
            {statusBanner && statusBanner.tone !== 'ready' && (
              <div className={styles.statusBanner} data-tone={statusBanner.tone}>
                <span className={styles.statusTitle}>
                  {statusBanner.spinning && (
                    <IconLoader2 size={13} className={dialogStyles.spinning} aria-hidden="true" />
                  )}{' '}
                  {statusBanner.title}
                </span>
                <span className={styles.statusDetail}>{statusBanner.detail}</span>
                <RemoteOAuthSetupLinks
                  status={runtimeStatus}
                  copyLabel={t('auth_login.remote_oauth_copy_link')}
                />
              </div>
            )}

            {error && (
              <div className={dialogStyles.alert} role="alert">
                {error}
              </div>
            )}

            {invite.last_error && isLive && (
              <div className={dialogStyles.alert} role="alert">
                {t('auth_login.remote_oauth_attempt_failed', { error: invite.last_error })}
              </div>
            )}

            {!isLive ? (
              <div className={styles.stack}>
                <div className={dialogStyles.alert} role="status">
                  {invite.status === 'cancelled'
                    ? t('auth_login.remote_oauth_status_cancelled')
                    : t('auth_login.remote_oauth_status_expired')}
                </div>
                {target && (
                  <div className={styles.actionRow}>
                    <button
                      type="button"
                      className={dialogStyles.primary}
                      onClick={() => setInvite(null)}
                    >
                      {t('auth_login.remote_oauth_create_another')}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <p className={styles.intro}>{t('auth_login.remote_oauth_share_instructions')}</p>

                <div className={styles.field}>
                  <span className={styles.label}>{t('auth_login.remote_oauth_link_label')}</span>
                  {shareUrl && urlParts ? (
                    <div className={dialogStyles.urlField}>
                      <span className={dialogStyles.urlText} title={shareUrl}>
                        <span className={dialogStyles.urlHost}>{urlParts.host}</span>
                        <span className={dialogStyles.urlRest}>{urlParts.rest}</span>
                      </span>
                      <CopyButton value={shareUrl} label={t('auth_login.remote_oauth_copy_link')} />
                    </div>
                  ) : (
                    <div className={styles.statusBanner} data-tone="warn">
                      <span className={styles.statusTitle}>
                        {t('auth_login.remote_oauth_url_pending')}
                      </span>
                      <span className={styles.statusDetail}>{invite.path}</span>
                    </div>
                  )}
                </div>

                {invite.code && (
                  <div className={styles.field}>
                    <span className={styles.label}>{t('auth_login.remote_oauth_code_label')}</span>
                    <div className={styles.codeBox}>
                      <output className={styles.codeDigits}>
                        {formatSixDigitDisplay(invite.code)}
                      </output>
                      <CopyButton
                        value={invite.code}
                        label={t('auth_login.remote_oauth_copy_code')}
                        showLabel
                      />
                    </div>
                    <p className={styles.hint}>{t('auth_login.remote_oauth_reusable_hint')}</p>
                  </div>
                )}

                {shareUrl && invite.code && (
                  <div className={styles.actionRow}>
                    <button
                      type="button"
                      className={dialogStyles.primary}
                      onClick={() => void handleCopyShareMessage()}
                    >
                      {copiedMessage
                        ? t('common.copied')
                        : t('auth_login.remote_oauth_copy_message')}
                    </button>
                    <button type="button" className={dialogStyles.secondary} onClick={onClose}>
                      {t('common.close')}
                    </button>
                  </div>
                )}

                <div className={styles.metaRow}>
                  <span>
                    {t('auth_login.remote_oauth_expires_at', {
                      time: formatDateTimeValue(invite.expires_at, i18n.language),
                    })}
                  </span>
                  {invite.verified_count > 0 && (
                    <span>
                      {t('auth_login.remote_oauth_verified_count', {
                        count: invite.verified_count,
                      })}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className={styles.stack}>
            <p className={styles.intro}>{t('auth_login.remote_oauth_setup_intro')}</p>

            {statusBanner && (
              <div className={styles.statusBanner} data-tone={statusBanner.tone}>
                <span className={styles.statusTitle}>
                  {statusBanner.spinning && (
                    <IconLoader2 size={13} className={dialogStyles.spinning} aria-hidden="true" />
                  )}{' '}
                  {statusBanner.title}
                </span>
                <span className={styles.statusDetail}>{statusBanner.detail}</span>
                {statusBanner.tone !== 'ready' && (
                  <RemoteOAuthSetupLinks
                    status={runtimeStatus}
                    copyLabel={t('auth_login.remote_oauth_copy_link')}
                  />
                )}
              </div>
            )}

            {effectiveTargetHint && (
              <div className={styles.targetCard}>
                <span className={styles.targetLabel}>
                  {t('auth_login.remote_oauth_target_account')}
                </span>
                <span className={styles.targetValue}>{effectiveTargetHint}</span>
              </div>
            )}

            {target?.proxyUrl && (
              <p className={dialogStyles.proxyNote}>
                <span>{t('auth_login.login_proxy_in_use')}</span>
                <code className={dialogStyles.proxyValue}>{maskProxyUrl(target.proxyUrl)}</code>
              </p>
            )}

            <div className={styles.field}>
              <label className={styles.label} htmlFor={noteInputId}>
                {t('auth_login.remote_oauth_note_label')}
              </label>
              <input
                id={noteInputId}
                className="input"
                type="text"
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('auth_login.remote_oauth_note_placeholder')}
              />
              <p className={styles.hint}>{t('auth_login.remote_oauth_note_hint')}</p>
            </div>

            <div className={styles.field}>
              <span className={styles.label}>{t('auth_login.remote_oauth_ttl_label')}</span>
              <div className={styles.ttlRow}>
                {TTL_OPTIONS.map((option) => (
                  <button
                    key={option.seconds}
                    type="button"
                    className={styles.ttlChip}
                    data-selected={ttlSeconds === option.seconds}
                    onClick={() => setTtlSeconds(option.seconds)}
                  >
                    {t(option.labelKey)}
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <div className={dialogStyles.alert} role="alert">
                {error}
              </div>
            )}

            <div className={styles.actionRow}>
              <button
                type="button"
                className={dialogStyles.primary}
                disabled={creating || !target || runtimeStatus?.enabled === false}
                onClick={() => void handleCreate()}
              >
                {creating && (
                  <IconLoader2 size={14} className={dialogStyles.spinning} aria-hidden="true" />
                )}
                {t('auth_login.remote_oauth_generate_button')}
              </button>
              <button type="button" className={dialogStyles.secondary} onClick={onClose}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
