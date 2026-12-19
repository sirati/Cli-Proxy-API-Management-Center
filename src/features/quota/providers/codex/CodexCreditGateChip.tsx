import { useTranslation } from 'react-i18next';
import type { AuthFileItem } from '@/types';
import type { QuotaClassMap } from '../../types';
import { resolveCodexCreditGateState } from './creditGate';

/** Plan-row chip next to "Credit balance": whether the proxy lets requests spend credits. */
export function CodexCreditGateChip({
  file,
  classes,
}: {
  file: AuthFileItem;
  classes: QuotaClassMap;
}) {
  const { t } = useTranslation();
  const state = resolveCodexCreditGateState(file);
  if (!state) return null;
  return (
    <span className={classes.codexPlanItem} title={t(`codex_quota.credit_gate_hint_${state}`)}>
      <span className={classes.codexPlanLabel}>{t('codex_quota.credit_gate_label')}</span>
      <span className={classes.codexPlanValue} data-credit-gate={state}>
        {t(`codex_quota.credit_gate_${state}`)}
      </span>
    </span>
  );
}
