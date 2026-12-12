import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiClient } from '@/services/api/client';
import type { AnthropicResetGrant } from '@/services/api/claudeResetGrants';
import { useNow } from '@/hooks/useNow';
import { moveGrant, orderedGrants, type ResetPlan } from './bankedQueue';
import styles from './BankedReset.module.scss';

interface Props {
  codexCredits?: number;
  authIndex: string;
  name: string;
  grants: readonly AnthropicResetGrant[];
  disabled: boolean;
  onActive: (value: boolean) => void;
}

export function BankedReset({ codexCredits, authIndex, name, grants, disabled, onActive }: Props) {
  const { t } = useTranslation();
  const now = useNow();
  const [session] = useState(() => apiClient.getConnectionRevision());
  const [plan, setPlan] = useState<ResetPlan>();
  const [draft, setDraft] = useState<string[]>();
  const [hours, setHours] = useState('12');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const url = '/credentials/banked-reset?' + new URLSearchParams({ auth_index: authIndex, name });
  const codex = codexCredits !== undefined;
  const count = codex ? Math.min(64, Math.max(0, Math.floor(codexCredits))) : 0;
  const eligible = orderedGrants(grants, now);
  const hasOptions = codex ? count > 0 : eligible.length > 0;
  const state =
    plan?.until &&
    Date.parse(plan.until) <= now &&
    (plan.state === 'armed' || plan.state === 'waiting')
      ? 'expired'
      : plan?.state;
  const active = state === 'armed' || state === 'waiting';
  useEffect(() => {
    onActive(active || busy || state === 'unknown');
  }, [active, busy, state, onActive]);
  useEffect(() => {
    if (!authIndex || session !== apiClient.getConnectionRevision()) return;
    let cancelled = false;
    const load = () =>
      void apiClient.get<ResetPlan>(url).then(
        (value) => {
          if (!cancelled && session === apiClient.getConnectionRevision()) {
            setPlan(value);
            setFailed(false);
          }
        },
        () => {
          if (!cancelled) setFailed(true);
        }
      );
    load();
    const timer = active ? setInterval(load, 30000) : undefined;
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [url, authIndex, session, reload, active]);
  const save = async (queue: string[]) => {
    if (!plan || busy || session !== apiClient.getConnectionRevision()) return;
    setBusy(true);
    try {
      const updated = await apiClient.put<ResetPlan>(url, {
        revision: plan.revision,
        grants: queue,
        until:
          queue.length && hours
            ? new Date(Date.now() + Number(hours) * 3600000).toISOString()
            : undefined,
      });
      if (session !== apiClient.getConnectionRevision()) return;
      setPlan(updated);
      setFailed(false);
      setDraft(undefined);
    } catch {
      setFailed(true);
      setDraft(undefined);
    } finally {
      setBusy(false);
    }
  };
  if (!authIndex || (!hasOptions && !active && (!plan || plan.state === 'off'))) return null;
  const label = (id: string) => grants.find((g) => g.id === id)?.label || id;
  const valid = codex
    ? draft && draft.length > 0 && draft.length <= count
    : draft?.length &&
      draft.every((id) =>
        eligible.some((g) => g.id === id && g.resetsLeft >= draft.filter((x) => x === id).length)
      );
  const queue = draft ?? (active ? plan?.grants : undefined);
  return (
    <section className={styles.box}>
      <div className={styles.row}>
        <strong>{t('banked.title')}</strong>
        {state && <span role="status">{t('banked.' + state)}</span>}
        {failed && (
          <button type="button" onClick={() => setReload((x) => x + 1)}>
            {t('banked.reload')}
          </button>
        )}
        {plan && !failed && !active && !draft && hasOptions && state !== 'unknown' && (
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => setDraft([codex ? 'codex_rate_limits' : eligible[0].id])}
          >
            {t('banked.setup')}
          </button>
        )}
        {(active || state === 'unknown' || state === 'declined') && (
          <button type="button" disabled={busy} onClick={() => void save([])}>
            {t('banked.stop')}
          </button>
        )}
      </div>
      {failed && <span role="alert">{t('banked.error')}</span>}
      {active && plan?.until && (
        <span>{t('banked.until', { time: new Date(plan.until).toLocaleString() })}</span>
      )}
      {draft && <p>{t(codex ? 'banked.codexHelp' : 'banked.help')}</p>}
      {codex && draft && (
        <label>
          {t('banked.maxUses')}{' '}
          <select
            disabled={busy}
            value={draft.length}
            onChange={(event) =>
              setDraft(Array(Number(event.target.value)).fill('codex_rate_limits'))
            }
          >
            {Array.from({ length: count }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      {codex && active && (
        <span>
          {t('banked.maxUses')} {queue?.length}
        </span>
      )}
      {!codex &&
        queue?.map((id, i) => (
          <div className={styles.row} key={i}>
            <span>
              {i + 1}. {label(id)}
            </span>
            {draft && (
              <>
                <button
                  type="button"
                  aria-label={t('banked.up')}
                  disabled={!i || busy}
                  onClick={() => setDraft(moveGrant(draft, i, -1))}
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={t('banked.down')}
                  disabled={i === draft.length - 1 || busy}
                  onClick={() => setDraft(moveGrant(draft, i, 1))}
                >
                  ↓
                </button>
                <button
                  type="button"
                  aria-label={t('banked.remove')}
                  disabled={busy}
                  onClick={() => setDraft(draft.filter((_, j) => i !== j))}
                >
                  ×
                </button>
              </>
            )}
          </div>
        ))}
      {draft && (
        <>
          {!codex &&
            eligible.map((g) => (
              <button
                type="button"
                key={g.id}
                disabled={
                  busy ||
                  draft.length >= 64 ||
                  draft.filter((id) => id === g.id).length >= g.resetsLeft
                }
                onClick={() => setDraft([...draft, g.id])}
              >
                + {label(g.id)} ·{' '}
                {g.endsAt ? new Date(g.endsAt).toLocaleString() : t('claude_reset.expiry_unknown')}
              </button>
            ))}
          <label>
            {t('banked.duration')}{' '}
            <select
              value={hours}
              onChange={(event) => setHours(event.target.value)}
              disabled={busy}
            >
              {[1, 3, 6, 12, 24, 48, 72, 168].map((h) => (
                <option key={h} value={h}>
                  {t('banked.hours', { count: h })}
                </option>
              ))}
              <option value="">{t('banked.noExpiry')}</option>
            </select>
          </label>
          <div className={styles.row}>
            <button type="button" disabled={busy} onClick={() => setDraft(undefined)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              disabled={!valid || busy || disabled || failed}
              onClick={() => void save(draft)}
            >
              {t('banked.enable', { count: draft.length })}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
