import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import type { AuthFileItem, UseOncePlanStep } from '@/types';
import {
  MAX_USE_ONCE_PLAN_STEPS,
  appendResetStep,
  initialUseOncePlan,
  removeResetStep,
  setUseStepTarget,
  planStepState,
  validateUseOncePlan,
} from '@/features/authFiles/useOncePlan';
import styles from './UseOncePlanModal.module.scss';

const DEFAULT_RESET_TARGET = 10;

export type UseOncePlanEditorProps = {
  file: AuthFileItem;
  steps: UseOncePlanStep[];
  busy: boolean;
  onChange: (steps: UseOncePlanStep[]) => void;
};

/** Step list of the use-once dialog: use targets, weekly reset rows and plan progress. */
export function UseOncePlanEditor({ file, steps, busy, onChange }: UseOncePlanEditorProps) {
  const { t } = useTranslation();
  // Raw input text per row, so an empty or partial number can be typed.
  const [targetText, setTargetText] = useState<Record<number, string>>({});

  const error = validateUseOncePlan(steps);
  const showProgress =
    file.useOnce === true && Boolean(file.useOncePlan) && file.useOnceStep !== undefined;
  const progressMatches =
    showProgress && JSON.stringify(file.useOncePlan) === JSON.stringify(steps);

  const replace = (next: UseOncePlanStep[]) => {
    setTargetText({});
    onChange(next);
  };

  const updateTarget = (index: number, raw: string) => {
    setTargetText((prev) => ({ ...prev, [index]: raw }));
    const value = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(value)) {
      onChange(setUseStepTarget(steps, index, value));
    }
  };

  return (
    <div className={styles.body}>
      <p className={styles.intro}>{t('auth_files.use_once_plan_intro')}</p>
      {showProgress && (
        <p className={styles.progress}>
          {file.useOncePhase === 'stopped'
            ? t('auth_files.use_once_plan_finished')
            : t('auth_files.use_once_progress', {
                current: (file.useOnceStep ?? 0) + 1,
                total: file.useOncePlan?.length ?? 0,
              })}
          {file.useOncePhase === 'reset' && ` · ${t('auth_files.use_once_waiting_reset')}`}
        </p>
      )}
      <ol className={styles.steps}>
        {steps.map((step, index) => {
          const beforeReset = steps[index + 1]?.action === 'reset';
          const state = progressMatches ? planStepState(file, index) : null;
          return (
            <li key={index} className={styles.step} data-step-action={step.action}>
              <span className={styles.stepIndex}>{index + 1}</span>
              {step.action === 'use' ? (
                <label className={styles.stepBody}>
                  <span>{t('auth_files.use_once_step_use')}</span>
                  <input
                    type="number"
                    className={`input ${styles.targetInput}`}
                    min={0}
                    max={100}
                    step={1}
                    value={beforeReset ? '0' : (targetText[index] ?? String(step.target))}
                    disabled={busy || beforeReset}
                    onChange={(event) => updateTarget(index, event.target.value)}
                  />
                  <span>%</span>
                </label>
              ) : (
                <span className={styles.stepBody}>
                  <span>{t('auth_files.use_once_step_reset')}</span>
                  <button
                    type="button"
                    className={styles.removeButton}
                    disabled={busy}
                    onClick={() => replace(removeResetStep(steps, index))}
                  >
                    {t('auth_files.use_once_remove_step')}
                  </button>
                </span>
              )}
              {state && (
                <span className={`${styles.state} ${styles[`state_${state}`]}`}>
                  {t(`auth_files.use_once_step_${state}`)}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <Button
        variant="secondary"
        size="sm"
        disabled={busy || steps.length + 2 > MAX_USE_ONCE_PLAN_STEPS}
        onClick={() => replace(appendResetStep(steps, DEFAULT_RESET_TARGET))}
      >
        {t('auth_files.use_once_add_reset')}
      </Button>
      <p className={styles.note}>{t('auth_files.use_once_reset_note')}</p>
      {error === 'target_range' && (
        <p className={styles.error}>{t('auth_files.min_remaining_invalid')}</p>
      )}
    </div>
  );
}

export type UseOncePlanModalProps = {
  file: AuthFileItem;
  busy: boolean;
  onClose: () => void;
  onStart: (file: AuthFileItem, steps: UseOncePlanStep[]) => void;
  onCancelPlan: (file: AuthFileItem) => void;
};

/**
 * Configures use once: a target, or a plan of use and weekly reset steps. The host
 * mounts it while open and keys it per credential, so the draft starts from the
 * credential's current plan.
 */
export function UseOncePlanModal({
  file,
  busy,
  onClose,
  onStart,
  onCancelPlan,
}: UseOncePlanModalProps) {
  const { t } = useTranslation();
  const [steps, setSteps] = useState<UseOncePlanStep[]>(() => initialUseOncePlan(file));
  const active = file.useOnce === true;

  return (
    <Modal
      open
      onClose={onClose}
      title={t('auth_files.use_once_plan_title', { name: file.name })}
      width={560}
      footer={
        <div className={styles.footer}>
          {active && (
            <Button variant="danger" size="sm" disabled={busy} onClick={() => onCancelPlan(file)}>
              {t('auth_files.use_once_cancel_plan')}
            </Button>
          )}
          <span className={styles.footerSpacer} />
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t('common.close')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={busy || validateUseOncePlan(steps) !== null}
            loading={busy}
            onClick={() => onStart(file, steps)}
          >
            {t(active ? 'auth_files.use_once_restart' : 'auth_files.use_once_start')}
          </Button>
        </div>
      }
    >
      <UseOncePlanEditor file={file} steps={steps} busy={busy} onChange={setSteps} />
    </Modal>
  );
}
