import { useState, type CSSProperties } from 'react';
import { getAuthFileRefreshKey } from '@/features/authFiles/manualRefresh';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Modal } from '@/components/ui/Modal';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { SubscriptionLapsedBadge } from './SubscriptionLapsedBadge';
import { UseOnceButtons } from './UseOnceButtons';
import { AuthFileActionsMenu } from './AuthFileActionsMenu';
import { activeUseOnceTarget } from '@/features/authFiles/useOncePlan';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { IconInfo, IconRefreshCw, IconSettings } from '@/components/ui/icons';
import { AuthFileStatusBars } from './AuthFileStatusBars';
import type { AuthFileItem } from '@/types';
import { statusBarDataFromRecentRequests } from '@/utils/recentRequests';
import { formatDateTimeValue, formatFileSize } from '@/utils/format';
import {
  formatModified,
  getAuthFileStatusMessage,
  hasAuthFileStatusWarning,
  getTypeColor,
  getTypeLabel,
  isRuntimeOnlyAuthFile,
  normalizeProviderKey,
  supportsAuthFileManualRefresh,
  type AuthFileQuotaFilter,
  type ResolvedTheme,
} from '@/features/authFiles/constants';
import { deriveAuthFileIdentity } from '@/features/authFiles/identity';
import { resolveAuthFileQuotaType } from '@/features/authFiles/logic';
import type { AuthFileStatusBarData } from '@/features/authFiles/hooks/useAuthFilesStatusBarCache';
import { AuthFileQuotaSection } from '@/features/authFiles/components/AuthFileQuotaSection';
import { InfoTip } from '@/components/ui/Tooltip';
import { needsRecoverySignIn, recoverySignInLabel } from '../recoveryValue';
import { AuthFileCooldownSection } from './AuthFileCooldownSection';
import { getSiwcBindingStatus, supportsSiwcBinding } from '@/features/oauth/siwcBinding';
import { SiwcStatusBadge } from '@/features/oauth/components/SiwcStatusBadge';
import styles from './AuthFileCard.module.scss';

export type AuthFileCardProps = {
  file: AuthFileItem;
  compact: boolean;
  selected: boolean;
  resolvedTheme: ResolvedTheme;
  disableControls: boolean;
  deleting: string | null;
  statusUpdating: Record<string, boolean>;
  manualRefreshing: Record<string, boolean>;
  cooldownResetting: Record<string, boolean>;
  quotaFilterType: AuthFileQuotaFilter;
  statusBarCache: Map<string, AuthFileStatusBarData>;
  /** One-time entrance delay; null/undefined disables entrance motion. */
  entranceDelayMs?: number | null;
  onRecovery?: (file: AuthFileItem) => void;
  onRemoteRelogin?: (file: AuthFileItem) => void;
  onShowModels: (file: AuthFileItem) => void;
  onDownload: (name: string) => void;
  onManualRefresh: (file: AuthFileItem) => void;
  onCooldownReset: (file: AuthFileItem) => void;
  onOpenPrefixProxyEditor: (file: AuthFileItem) => void;
  onDelete: (name: string) => void;
  onToggleStatus: (file: AuthFileItem, enabled: boolean, useOnceTarget?: number) => void;
  onToggleSelect: (name: string) => void;
  /** Opens the use-once dialog; Claude and Codex only. */
  onOpenUseOnce?: (file: AuthFileItem) => void;
  /** Codex credit toggle; omitted hides it. */
  onToggleCreditUsage?: (file: AuthFileItem, allow: boolean) => void;
  creditUsageUpdating?: boolean;
};

export function AuthFileCard(props: AuthFileCardProps) {
  const { t, i18n } = useTranslation();
  const {
    file,
    compact,
    selected,
    resolvedTheme,
    disableControls,
    deleting,
    statusUpdating,
    manualRefreshing,
    cooldownResetting,
    quotaFilterType,
    statusBarCache,
    entranceDelayMs,
    onShowModels,
    onDownload,
    onManualRefresh,
    onCooldownReset,
    onOpenPrefixProxyEditor,
    onDelete,
    onToggleStatus,
    onToggleSelect,
    onOpenUseOnce,
    onRemoteRelogin,
    onToggleCreditUsage,
    creditUsageUpdating,
  } = props;

  const isRuntimeOnly = isRuntimeOnlyAuthFile(file);
  const providerKey = normalizeProviderKey(String(file.type ?? file.provider ?? 'unknown'));
  const isAistudio = providerKey === 'aistudio';
  const showModelsButton = !isRuntimeOnly || isAistudio;
  const supportsRemoteRelogin =
    !isRuntimeOnly &&
    providerKey !== 'vertex' &&
    providerKey !== 'aistudio' &&
    Boolean(onRemoteRelogin);
  const supportsUseOnce =
    !isRuntimeOnly && (providerKey === 'claude' || providerKey === 'codex') && Boolean(onOpenUseOnce);
  const showCreditToggle =
    providerKey === 'codex' && !isRuntimeOnly && file.allowCreditUsage !== undefined;
  const showManualRefreshButton = !isRuntimeOnly && supportsAuthFileManualRefresh(providerKey);
  const isManualRefreshing = manualRefreshing[getAuthFileRefreshKey(file)] === true;
  const typeLabel = getTypeLabel(t, providerKey);
  const typeColor = getTypeColor(providerKey, resolvedTheme);

  const quotaType = resolveAuthFileQuotaType(file, quotaFilterType);
  const showQuotaLayout = Boolean(quotaType) && !isRuntimeOnly && !compact;

  const successCount = file.successCount ?? 0;
  const failureCount = file.failureCount ?? 0;
  const controlPlaneSuccessCount = file.controlPlaneSuccessCount ?? 0;
  const controlPlaneFailureCount = file.controlPlaneFailureCount ?? 0;
  const controlPlaneTotalCount = controlPlaneSuccessCount + controlPlaneFailureCount;
  const proxyRejectedCount = file.proxyRejectedCount ?? 0;
  const authIndexKey = typeof file.authIndex === 'string' ? file.authIndex : null;
  const isCooldownResetting = Boolean(authIndexKey && cooldownResetting[authIndexKey]);
  const statusData =
    (authIndexKey && statusBarCache.get(authIndexKey)) ||
    statusBarDataFromRecentRequests(file.recentRequests ?? []);

  const rawStatusMessage = getAuthFileStatusMessage(file);
  const hasStatusWarning = hasAuthFileStatusWarning(file);
  // Only the backend's sign-in verdict earns a prompt. Its technical reason (the status
  // message) moves into the prompt's tip instead of a second warning above it.
  const needsSignIn = needsRecoverySignIn(file.recovery);
  const signInLabel = needsSignIn ? recoverySignInLabel(t, file.recovery) : '';
  const hasValidationCooldown = Boolean(
    file.cooldownSnapshot?.records?.some((record) => record.reason === 'validation_required')
  );
  const needsAccountVerification = Boolean(
    file.terminalReason === 'validation_required' ||
      rawStatusMessage === 'validation_required' ||
      hasValidationCooldown ||
      (file.disabled === true && file.validationUrl)
  );
  const showStatusWarning = Boolean(
    rawStatusMessage && hasStatusWarning && !needsSignIn && !needsAccountVerification
  );
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [verifyLinkCopied, setVerifyLinkCopied] = useState(false);

  const handleCopyValidationUrl = async () => {
    const url = file.validationUrl;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setVerifyLinkCopied(true);
      window.setTimeout(() => setVerifyLinkCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setVerifyLinkCopied(true);
        window.setTimeout(() => setVerifyLinkCopied(false), 2000);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  const priorityValue = Number.isSafeInteger(file.priority) ? file.priority : undefined;
  const weightValue = Number.isSafeInteger(file.weight) ? file.weight : undefined;
  const noteValue = typeof file.note === 'string' ? file.note.trim() : '';
  // Lead with account identity and use the file name as secondary text.
  const identity = deriveAuthFileIdentity(file);
  const siwcExpires = file.siwcExpiresAt
    ? formatDateTimeValue(file.siwcExpiresAt, i18n.language)
    : '';

  // Capture the entrance delay once so subsequent updates do not interrupt it.
  const [mountEntranceDelayMs] = useState<number | null>(entranceDelayMs ?? null);
  const cardClasses = [
    styles.card,
    compact ? styles.cardCompact : '',
    selected ? styles.cardSelected : '',
    file.disabled === true ? styles.cardDisabled : '',
    mountEntranceDelayMs != null ? styles.cardEnter : '',
  ]
    .filter(Boolean)
    .join(' ');
  const cardStyle =
    mountEntranceDelayMs != null
      ? ({ '--card-delay': `${mountEntranceDelayMs}ms` } as CSSProperties)
      : undefined;

  return (
    <article className={cardClasses} style={cardStyle}>
      <header className={styles.head}>
        {!isRuntimeOnly && (
          <SelectionCheckbox
            checked={selected}
            onChange={() => onToggleSelect(file.name)}
            className={styles.selection}
            ariaLabel={t('auth_files.card_select', { name: file.name })}
            title={t('auth_files.card_select', { name: file.name })}
          />
        )}
        <h3 className={styles.identity}>
          <span
            className={styles.providerBadge}
            style={{
              backgroundColor: typeColor.bg,
              color: typeColor.text,
              ...(typeColor.border ? { border: typeColor.border } : {}),
            }}
          >
            {typeLabel}
          </span>
          <span
            className={`${styles.account} ${identity.kind === 'fileName' ? styles.accountMono : ''}`}
            title={identity.primary}
          >
            {identity.primary}
          </span>
        </h3>
        {isRuntimeOnly && (
          <span className={styles.runtimeLabel}>{t('auth_files.type_virtual')}</span>
        )}
      </header>

      {identity.secondary && (
        <p className={styles.fileName} title={identity.fullName}>
          {identity.secondary}
        </p>
      )}

      {!compact && noteValue && (
        <p className={styles.note} title={noteValue}>
          {noteValue}
        </p>
      )}

      {showStatusWarning && (
        <div className={styles.warning} title={rawStatusMessage}>
          <IconInfo className={styles.warningIcon} size={14} />
          <span>{rawStatusMessage}</span>
        </div>
      )}

      {needsAccountVerification && (
        <div className={styles.signIn}>
          <span className={styles.signInStatus}>
            <span className={styles.signInDot} aria-hidden="true" />
            {file.disabled === true ? 'Verification required' : 'Verification cooldown'}
          </span>
          {rawStatusMessage && rawStatusMessage !== 'validation_required' && (
            <InfoTip content={rawStatusMessage} label="Verification required" />
          )}
          {file.validationUrl ? (
            <button
              type="button"
              className={styles.signInAction}
              onClick={() => {
                setVerifyLinkCopied(false);
                setVerifyModalOpen(true);
              }}
              aria-haspopup="dialog"
              title="View or copy Google account verification link"
            >
              {file.validationUrlText || 'Authenticate now'}
            </button>
          ) : (
            <button
              type="button"
              className={styles.signInAction}
              disabled={disableControls || !props.onRecovery}
              onClick={() => props.onRecovery?.(file)}
              aria-haspopup="dialog"
            >
              Authenticate now
            </button>
          )}
        </div>
      )}

      {file.validationUrl && (
        <Modal
          open={verifyModalOpen}
          title="Verify Google account"
          onClose={() => setVerifyModalOpen(false)}
          footer={
            <div className={styles.verifyModalFooter}>
              <Button variant="secondary" size="sm" onClick={() => setVerifyModalOpen(false)}>
                Close
              </Button>
              <a
                href={file.validationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.verifyModalOpenLink}
              >
                Open in new tab
              </a>
              <Button variant="primary" size="sm" onClick={handleCopyValidationUrl}>
                {verifyLinkCopied ? 'Copied!' : 'Copy link'}
              </Button>
            </div>
          }
        >
          <div className={styles.verifyModalBody}>
            <p className={styles.verifyModalNotice}>
              <strong>Single-account session required:</strong> Open this link in a browser
              container, profile, or private window where{' '}
              <strong>only {file.email || identity.primary}</strong> is signed in. Google&apos;s
              verification page fails if any other Google account is signed into the same browser
              session.
            </p>
            {file.disabled !== true && (
              <p className={styles.verifyModalHint}>
                This credential is currently in a 5-minute automatic retry cooldown. You can wait
                for the automatic retry, or copy the link to verify immediately.
              </p>
            )}
            <div className={styles.verifyModalUrlBox}>
              <code>{file.validationUrl}</code>
            </div>
          </div>
        </Modal>
      )}

      {needsSignIn && !needsAccountVerification && (
        <div className={styles.signIn}>
          <span className={styles.signInStatus}>
            <span className={styles.signInDot} aria-hidden="true" />
            {signInLabel}
          </span>
          {rawStatusMessage && <InfoTip content={rawStatusMessage} label={signInLabel} />}
          <button
            type="button"
            className={styles.signInAction}
            disabled={disableControls || !props.onRecovery}
            onClick={() => props.onRecovery?.(file)}
            aria-haspopup="dialog"
          >
            {t('recovery.sign_in')}
          </button>
        </div>
      )}

      <AuthFileCooldownSection
        snapshot={file.cooldownSnapshot}
        resetting={isCooldownResetting}
        resetDisabled={
          disableControls ||
          statusUpdating[getAuthFileRefreshKey(file)] === true ||
          isManualRefreshing
        }
        onReset={authIndexKey ? () => onCooldownReset(file) : undefined}
      />

      <div className={styles.health}>
        <div className={styles.healthHead}>
          <span className={styles.healthLabel}>{t('auth_files.card_requests')}</span>
          <span className={styles.healthCounts}>
            <span
              className={`${styles.countOk} ${successCount > 0 ? styles.countLive : ''}`}
              title={t('stats.success')}
            >
              {t('stats.success')} {successCount}
            </span>
            <span
              className={`${styles.countFail} ${failureCount > 0 ? styles.countLive : ''}`}
              title={t('stats.failure')}
            >
              {t('stats.failure')} {failureCount}
            </span>
          </span>
        </div>
        {(controlPlaneTotalCount > 0 || proxyRejectedCount > 0) && (
          <div className={styles.healthAuxCounts}>
            {controlPlaneTotalCount > 0 && (
              <span
                className={styles.countControlPlane}
                title={`Non-inference metadata & quota checks (${controlPlaneSuccessCount} ok, ${controlPlaneFailureCount} failed)`}
              >
                Control plane {controlPlaneSuccessCount}
                {controlPlaneFailureCount > 0 ? ` (${controlPlaneFailureCount} err)` : ''}
              </span>
            )}
            {proxyRejectedCount > 0 && (
              <span
                className={styles.countProxyRejected}
                title="Requests rejected locally by the proxy (cooldown, backoff, quarantine, or TOS pause) without an upstream failure"
              >
                Proxy rejected {proxyRejectedCount}
              </span>
            )}
          </div>
        )}
        <AuthFileStatusBars file={file} statusData={statusData} styles={styles} />
      </div>

      <div className={styles.metaRow}>
        <span title={t('auth_files.file_size')}>{file.size ? formatFileSize(file.size) : '-'}</span>
        <span className={styles.metaDivider} aria-hidden="true">
          ·
        </span>
        <span title={t('auth_files.file_modified')}>{formatModified(file)}</span>
        {priorityValue !== undefined && (
          <>
            <span className={styles.metaDivider} aria-hidden="true">
              ·
            </span>
            <span className={styles.metaPriority} title={t('auth_files.priority_hint')}>
              <span className={styles.metaMetricLabel}>{t('auth_files.priority_display')}</span>
              <span>{priorityValue}</span>
            </span>
          </>
        )}
        {weightValue !== undefined && (
          <>
            <span className={styles.metaDivider} aria-hidden="true">
              ·
            </span>
            <span className={styles.metaWeight} title={t('auth_files.weight_tooltip')}>
              <span className={styles.metaMetricLabel}>{t('auth_files.weight_display')}</span>
              <span>{weightValue}</span>
            </span>
          </>
        )}
      </div>

      {supportsSiwcBinding(file) && (
        <div className={styles.siwcRow}>
          <SiwcStatusBadge status={getSiwcBindingStatus(file)} />
          {siwcExpires && (
            <span className={styles.siwcExpires} title={file.siwcExpiresAt}>
              {t('siwc.expires', { date: siwcExpires })}
            </span>
          )}
        </div>
      )}

      {showQuotaLayout && quotaType && (
        <AuthFileQuotaSection file={file} quotaType={quotaType} disableControls={disableControls} />
      )}

      <footer className={styles.actions}>
        <div className={styles.actionsMain}>
          <AuthFileActionsMenu
            name={file.name}
            disabled={disableControls || isManualRefreshing}
            showRemoteRelogin={supportsRemoteRelogin}
            showUseOnce={supportsUseOnce}
            showModels={showModelsButton}
            showDownload={!isRuntimeOnly}
            showDelete={!isRuntimeOnly}
            deleting={deleting === file.name}
            allowCreditUsage={showCreditToggle ? file.allowCreditUsage : undefined}
            creditUsageUpdating={creditUsageUpdating}
            onRemoteRelogin={() => onRemoteRelogin?.(file)}
            onUseOnce={() => onOpenUseOnce?.(file)}
            onShowModels={() => onShowModels(file)}
            onDownload={() => onDownload(file.name)}
            onDelete={() => onDelete(file.name)}
            onToggleCreditUsage={
              onToggleCreditUsage ? (allow) => onToggleCreditUsage(file, allow) : undefined
            }
          />
          {!isRuntimeOnly && (
            <div className={styles.utilityActions}>
              {showManualRefreshButton && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onManualRefresh(file)}
                  className={styles.iconButton}
                  title={t('auth_files.manual_refresh_button')}
                  disabled={
                    disableControls ||
                    file.disabled ||
                    statusUpdating[getAuthFileRefreshKey(file)] === true ||
                    isManualRefreshing
                  }
                >
                  {isManualRefreshing ? <LoadingSpinner size={14} /> : <IconRefreshCw size={15} />}
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenPrefixProxyEditor(file)}
                className={styles.iconButton}
                title={t('auth_files.prefix_proxy_button')}
                disabled={disableControls || isManualRefreshing}
              >
                <IconSettings size={15} />
              </Button>
            </div>
          )}
        </div>
        {!isRuntimeOnly && (
          <div className={styles.toggleWrap}>
            {file.subscriptionLapsed === true && <SubscriptionLapsedBadge />}
            {file.useOnce ? (
              <UseOnceButtons
                // A stopped run restarts at the saved minimum, as before plans existed.
                minRemaining={
                  file.routingStopped === true && file.useOncePhase !== 'reset'
                    ? (file.minRemaining ?? 0)
                    : activeUseOnceTarget(file)
                }
                credentialDisabled={file.disabled === true}
                routingStopped={file.routingStopped === true}
                phase={file.useOncePhase}
                disabled={
                  disableControls ||
                  statusUpdating[getAuthFileRefreshKey(file)] === true ||
                  isManualRefreshing
                }
                onStart={(target) => onToggleStatus(file, true, target)}
              />
            ) : (
              <>
                <span className={styles.toggleLabel}>{t('auth_files.status_toggle_label')}</span>
                <ToggleSwitch
                  ariaLabel={t('auth_files.card_toggle', { name: file.name })}
                  checked={!file.disabled}
                  disabled={
                    disableControls ||
                    statusUpdating[getAuthFileRefreshKey(file)] === true ||
                    isManualRefreshing
                  }
                  onChange={(value) => onToggleStatus(file, value)}
                />
              </>
            )}
          </div>
        )}
      </footer>
    </article>
  );
}
