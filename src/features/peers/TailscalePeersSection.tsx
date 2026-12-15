import { useCallback, useEffect, useRef, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconRefreshCw, IconSatellite } from '@/components/ui/icons';
import {
  peersApi,
  type PeersStateResponse,
  type TailscalePeerDiscoveryView,
  type TailscalePeersResponse,
} from '@/services/api/peers';
import { useNotificationStore } from '@/stores';
import styles from './PeersPage.module.scss';

export interface TailscalePeersSectionProps {
  onPeersUpdated: (peers?: PeersStateResponse) => void;
}

function formatSasCode(code?: string): string {
  if (!code) return '';
  const digits = code.replace(/\s+/g, '');
  if (digits.length === 6) {
    return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  }
  return digits;
}

export function TailscalePeersSection({ onPeersUpdated }: TailscalePeersSectionProps) {
  const { showNotification } = useNotificationStore();
  const [tsState, setTsState] = useState<TailscalePeersResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyNodeId, setBusyNodeId] = useState<string | null>(null);
  const prevPairedNodesRef = useRef<Set<string>>(new Set());

  const loadTailscale = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await peersApi.getTailscalePeers();
      setTsState(res);

      // Detect newly completed pairing observed through polling (when the other side confirmed second).
      const newlyPaired: TailscalePeerDiscoveryView[] = [];
      const nextPaired = new Set<string>();
      for (const peer of res.peers) {
        if (peer.already_paired || peer.pair_session?.state === 'paired') {
          nextPaired.add(peer.node_id);
          if (
            peer.pair_session?.state === 'paired' &&
            !prevPairedNodesRef.current.has(peer.node_id)
          ) {
            newlyPaired.push(peer);
          }
        }
      }
      prevPairedNodesRef.current = nextPaired;
      if (newlyPaired.length > 0) {
        for (const p of newlyPaired) {
          showNotification(`Direct peering enabled with ${p.display_name}`, 'success');
        }
        onPeersUpdated();
      }
    } catch {
      // Older proxy without /peers/tailscale: keep section hidden.
      if (!silent) setTsState(null);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onPeersUpdated, showNotification]);

  useEffect(() => {
    void loadTailscale(false);
  }, [loadTailscale]);

  const hasActivePairing = Boolean(
    tsState?.peers.some((p) => {
      const st = p.pair_session?.state;
      return (
        st === 'waiting_for_peer' ||
        st === 'incoming_request' ||
        st === 'verify_code' ||
        st === 'waiting_for_confirm'
      );
    })
  );

  useEffect(() => {
    if (!tsState?.enabled) return;
    const intervalMs = hasActivePairing ? 2000 : 12000;
    const timer = window.setInterval(() => {
      void loadTailscale(true);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [tsState?.enabled, hasActivePairing, loadTailscale]);

  const handleStartPair = useCallback(
    async (peer: TailscalePeerDiscoveryView) => {
      setBusyNodeId(peer.node_id);
      try {
        const res = await peersApi.startTailscalePair(peer.node_id);
        if (res.session.state === 'verify_code' && res.session.sas_code) {
          showNotification(
            `Verification code ready for ${peer.display_name}: ${formatSasCode(res.session.sas_code)}`,
            'info'
          );
        } else {
          showNotification(
            `Waiting for ${peer.display_name} to also click Enable direct peering`,
            'info'
          );
        }
        await loadTailscale(true);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to initiate peering';
        showNotification(message, 'error');
        await loadTailscale(true);
      } finally {
        setBusyNodeId(null);
      }
    },
    [loadTailscale, showNotification]
  );

  const handleConfirmPair = useCallback(
    async (peer: TailscalePeerDiscoveryView) => {
      setBusyNodeId(peer.node_id);
      try {
        const res = await peersApi.confirmTailscalePair(peer.node_id);
        if (res.session.state === 'paired') {
          prevPairedNodesRef.current.add(peer.node_id);
          showNotification(`Direct peering enabled with ${peer.display_name}`, 'success');
          onPeersUpdated(res.peers);
        } else {
          showNotification(
            `Confirmed code; waiting for ${peer.display_name} to confirm`,
            'info'
          );
        }
        await loadTailscale(true);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to confirm peering';
        showNotification(message, 'error');
        await loadTailscale(true);
      } finally {
        setBusyNodeId(null);
      }
    },
    [loadTailscale, onPeersUpdated, showNotification]
  );

  const handleCancelPair = useCallback(
    async (peer: TailscalePeerDiscoveryView) => {
      setBusyNodeId(peer.node_id);
      try {
        await peersApi.cancelTailscalePair(peer.node_id);
        showNotification(`Cancelled peering with ${peer.display_name}`, 'info');
        await loadTailscale(true);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to cancel peering';
        showNotification(message, 'error');
      } finally {
        setBusyNodeId(null);
      }
    },
    [loadTailscale, showNotification]
  );

  if (!tsState?.enabled) {
    return null;
  }

  const selfIp = tsState.self?.tailscale_ips?.[0] || '';

  return (
    <Card
      title="Tailscale Devices (Automatic Direct Peering)"
      extra={
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void loadTailscale(false)}
          disabled={loading}
        >
          <IconRefreshCw size={14} />
          Refresh Devices
        </Button>
      }
    >
      <div className={styles.tailscaleBanner}>
        <div className={styles.identityRow}>
          <span>This Tailscale node:</span>
          {tsState.self ? (
            <>
              <code className={styles.monoCode}>{tsState.self.hostname || tsState.self.dns_name}</code>
              {selfIp && <code className={styles.monoCode}>{selfIp}:{tsState.peer_port}</code>}
            </>
          ) : (
            <span className={styles.peerMeta}>Not joined</span>
          )}
          <span
            className={`${styles.badge} ${
              tsState.backend_state === 'Running' ? styles.badgeHealthy : styles.badgeWarning
            }`}
          >
            {tsState.backend_state || 'Unavailable'}
          </span>
        </div>
        {tsState.error && (
          <div className={styles.tailscaleError}>
            Tailscale LocalAPI error: {tsState.error}
          </div>
        )}
        {!tsState.error && tsState.backend_state && tsState.backend_state !== 'Running' && (
          <div className={styles.peerMeta}>
            Run <code className={styles.monoCode}>sudo cliproxyman join-tailscale</code> to join
            the isolated Tailscale instance to your tailnet.
          </div>
        )}
      </div>

      {!tsState.peers.length ? (
        <EmptyState
          title="No other Tailscale devices visible"
          description="Join another device running CLIProxyAPI to this tailnet to enable one-click direct peering with 6-digit code verification."
        />
      ) : (
        <div className={styles.sectionGrid}>
          {tsState.peers.map((peer) => {
            const sess = peer.pair_session;
            const busy = busyNodeId === peer.node_id;
            const state = sess?.state;

            return (
              <div key={peer.node_id} className={styles.peerCard}>
                <div className={styles.peerCardHeader}>
                  <div>
                    <div className={styles.peerName}>{peer.display_name}</div>
                    <div className={styles.peerMeta}>
                      {peer.ip || 'No IP'}
                      {peer.dns_name ? ` · ${peer.dns_name}` : ''}
                      {peer.os ? ` · ${peer.os}` : ''}
                    </div>
                  </div>
                  <div className={styles.badgeGroup}>
                    <span
                      className={`${styles.badge} ${
                        peer.online ? styles.badgeHealthy : styles.badgeDanger
                      }`}
                    >
                      {peer.online ? 'Online' : 'Offline'}
                    </span>
                    {peer.cliproxy_detected && (
                      <span className={`${styles.badge} ${styles.badgeHealthy}`}>
                        CLIProxy ready
                      </span>
                    )}
                    {peer.already_paired && (
                      <span className={`${styles.badge} ${styles.badgeHealthy}`}>Paired</span>
                    )}
                  </div>
                </div>

                {state === 'waiting_for_peer' && (
                  <div className={styles.pairBox}>
                    <div className={styles.pairStatusText}>
                      Waiting for <strong>{peer.display_name}</strong> to also click{' '}
                      <strong>Enable direct peering</strong>...
                    </div>
                    {sess?.last_error && (
                      <div className={styles.tailscaleError}>{sess.last_error}</div>
                    )}
                    <div className={styles.pairActions}>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleCancelPair(peer)}
                        disabled={busy}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}

                {state === 'incoming_request' && (
                  <div className={styles.pairBox}>
                    <div className={styles.pairStatusText}>
                      <strong>{peer.display_name}</strong> wants to enable direct peering with this
                      device.
                    </div>
                    <div className={styles.pairActions}>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handleStartPair(peer)}
                        disabled={busy}
                      >
                        <IconSatellite size={14} />
                        Accept & Show 6-Digit Code
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleCancelPair(peer)}
                        disabled={busy}
                      >
                        Decline
                      </Button>
                    </div>
                  </div>
                )}

                {state === 'verify_code' && sess?.sas_code && (
                  <div className={styles.pairBox}>
                    <div className={styles.pairStatusText}>
                      Confirm that <strong>{peer.display_name}</strong> displays this exact 6-digit
                      code:
                    </div>
                    <div className={styles.sasCode} data-testid="tailscale-sas-code">
                      {formatSasCode(sess.sas_code)}
                    </div>
                    <div className={styles.pairActions}>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handleConfirmPair(peer)}
                        disabled={busy}
                      >
                        Yes, it&apos;s the same
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleCancelPair(peer)}
                        disabled={busy}
                      >
                        No / Cancel
                      </Button>
                    </div>
                  </div>
                )}

                {state === 'waiting_for_confirm' && (
                  <div className={styles.pairBox}>
                    <div className={styles.pairStatusText}>
                      Confirmed! Waiting for <strong>{peer.display_name}</strong> to confirm the
                      6-digit code
                      {sess?.sas_code ? ` (${formatSasCode(sess.sas_code)})` : ''}...
                    </div>
                    <div className={styles.pairActions}>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleCancelPair(peer)}
                        disabled={busy}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}

                {(!state || state === 'idle' || state === 'cancelled' || state === 'failed' || state === 'paired') && (
                  <div className={styles.pairActions}>
                    <Button
                      variant={peer.already_paired ? 'secondary' : 'primary'}
                      size="sm"
                      onClick={() => void handleStartPair(peer)}
                      disabled={busy || !peer.online}
                    >
                      <IconSatellite size={14} />
                      {peer.already_paired ? 'Re-pair over Tailscale' : 'Enable direct peering'}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
