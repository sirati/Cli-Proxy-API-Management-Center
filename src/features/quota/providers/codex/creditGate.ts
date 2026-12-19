import type { AuthFileItem } from '@/types';

export type CodexCreditGateState = 'allowed' | 'blocked' | 'held';

/** What the proxy does with the credit balance; null when the server does not report it. */
export function resolveCodexCreditGateState(file: AuthFileItem): CodexCreditGateState | null {
  if (file.allowCreditUsage === undefined) return null;
  if (file.allowCreditUsage) return 'allowed';
  return file.creditGateHeld ? 'held' : 'blocked';
}
