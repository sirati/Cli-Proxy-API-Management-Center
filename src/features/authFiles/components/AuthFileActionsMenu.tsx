import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { IconEllipsis } from '@/components/ui/icons';
import styles from './AuthFileCard.module.scss';

export type AuthFileActionsMenuProps = {
  name: string;
  disabled: boolean;
  showRemoteRelogin?: boolean;
  showUseOnce: boolean;
  showModels: boolean;
  showDownload: boolean;
  showDelete: boolean;
  deleting: boolean;
  /** Codex only: undefined hides the credit toggle. */
  allowCreditUsage?: boolean;
  creditUsageUpdating?: boolean;
  onRemoteRelogin?: () => void;
  onUseOnce: () => void;
  onShowModels: () => void;
  onDownload: () => void;
  onDelete: () => void;
  onToggleCreditUsage?: (allow: boolean) => void;
};

/** Kebab menu holding the less frequent card actions. */
export function AuthFileActionsMenu({
  name,
  disabled,
  showRemoteRelogin = false,
  showUseOnce,
  showModels,
  showDownload,
  showDelete,
  deleting,
  allowCreditUsage,
  creditUsageUpdating = false,
  onRemoteRelogin,
  onUseOnce,
  onShowModels,
  onDownload,
  onDelete,
  onToggleCreditUsage,
}: AuthFileActionsMenuProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const closeMenu = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  };

  const run = (action: () => void) => {
    closeMenu(true);
    action();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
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

  const showCreditToggle = allowCreditUsage !== undefined && Boolean(onToggleCreditUsage);
  const showRemoteReloginAction = showRemoteRelogin && Boolean(onRemoteRelogin);
  if (
    !showRemoteReloginAction &&
    !showUseOnce &&
    !showModels &&
    !showDownload &&
    !showDelete &&
    !showCreditToggle
  ) {
    return null;
  }

  return (
    <span ref={rootRef} className={styles.menuWrap}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.menuButton}
        aria-label={t('auth_files.actions_menu', { name })}
        title={t('auth_files.actions_menu', { name })}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        {deleting ? <LoadingSpinner size={14} /> : <IconEllipsis size={16} />}
      </button>
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          className={styles.menu}
          onKeyDown={handleKeyDown}
        >
          {showRemoteReloginAction && (
            <button
              type="button"
              role="menuitem"
              disabled={disabled}
              onClick={() => run(() => onRemoteRelogin?.())}
            >
              {t('auth_files.remote_relogin_menu')}
            </button>
          )}
          {showUseOnce && (
            <button
              type="button"
              role="menuitem"
              disabled={disabled}
              onClick={() => run(onUseOnce)}
            >
              {t('auth_files.use_once_menu')}
            </button>
          )}
          {showModels && (
            <button
              type="button"
              role="menuitem"
              disabled={disabled}
              onClick={() => run(onShowModels)}
            >
              {t('auth_files.models_button')}
            </button>
          )}
          {showDownload && (
            <button
              type="button"
              role="menuitem"
              disabled={disabled}
              onClick={() => run(onDownload)}
            >
              {t('auth_files.download_button')}
            </button>
          )}
          {showCreditToggle && (
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={allowCreditUsage === true}
              disabled={disabled || creditUsageUpdating}
              onClick={() => run(() => onToggleCreditUsage?.(!allowCreditUsage))}
            >
              <span className={styles.menuCheckMark} aria-hidden="true">
                {allowCreditUsage ? '✓' : ''}
              </span>
              {t('auth_files.credit_usage_menu')}
            </button>
          )}
          {showDelete && (
            <button
              type="button"
              role="menuitem"
              className={styles.menuDanger}
              disabled={disabled || deleting}
              onClick={() => run(onDelete)}
            >
              {t('auth_files.delete_button')}
            </button>
          )}
        </div>
      )}
    </span>
  );
}
