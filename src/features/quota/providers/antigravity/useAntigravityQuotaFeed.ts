import { useEffect, useRef } from 'react';
import type { AuthFileItem } from '@/types';
import { ANTIGRAVITY_QUOTA_FEED } from './quotaFeed';

/**
 * Shows the proxy's latest Antigravity record on this card while it is
 * mounted and `active`. Pass null for any other provider.
 */
export function useAntigravityQuotaFeed(file: AuthFileItem | null, active: boolean) {
  const fileRef = useRef(file);
  useEffect(() => {
    fileRef.current = file;
  });

  // A reloaded file list hands over new objects for the same credential;
  // resubscribe only when the credential itself changes.
  const identity = file ? `${file.name}\0${String(file.auth_index ?? file.authIndex ?? '')}` : '';
  useEffect(() => {
    if (!identity || !active) return;
    return ANTIGRAVITY_QUOTA_FEED.subscribe(() => fileRef.current);
  }, [identity, active]);
}
