import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import {
  IconCopy,
  IconPencil,
  IconPlus,
  IconRefreshCw,
  IconSatellite,
  IconTrash2,
} from '@/components/ui/icons';
import {
  peersApi,
  type PeerInboundView,
  type PeerLinkBundle,
  type PeerOutboundView,
  type PeersStateResponse,
} from '@/services/api/peers';
import { useNotificationStore } from '@/stores';
import { TailscalePeersSection } from './TailscalePeersSection';
import styles from './PeersPage.module.scss';

interface InboundFormState {
  isEdit: boolean;
  id: string;
  name: string;
  enabled: boolean;
  providers: string[];
  accounts: string[];
  excludeAccounts: string[];
  allowTransit: boolean;
  shareSessionAffinity: boolean;
}

interface OutboundFormState {
  isEdit: boolean;
  id: string;
  name: string;
  url: string;
  token: string;
  enabled: boolean;
  priority: string;
  proxyUrl: string;
  syncInterval: string;
  bundleDraft: string;
}

const DEFAULT_INBOUND_FORM: InboundFormState = {
  isEdit: false,
  id: '',
  name: '',
  enabled: true,
  providers: [],
  accounts: [],
  excludeAccounts: [],
  allowTransit: true,
  shareSessionAffinity: true,
};

const DEFAULT_OUTBOUND_FORM: OutboundFormState = {
  isEdit: false,
  id: '',
  name: '',
  url: '',
  token: '',
  enabled: true,
  priority: '0',
  proxyUrl: '',
  syncInterval: '',
  bundleDraft: '',
};

function toggleItem(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function formatModeBadge(mode?: string): { label: string; className: string } {
  switch (mode) {
    case 'side-channel':
      return { label: 'Side-channel (SSE)', className: styles.badgeHealthy };
    case 'side-channel-poll':
      return { label: 'Side-channel (poll)', className: styles.badgeHealthy };
    case 'native-fallback':
      return { label: 'Native fallback', className: styles.badgeWarning };
    default:
      return { label: 'Disconnected', className: styles.badgeDanger };
  }
}

export function PeersPage() {
  const { showNotification, showConfirmation } = useNotificationStore();

  const [data, setData] = useState<PeersStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [syncIntervalDraft, setSyncIntervalDraft] = useState('15s');
  const [maxHopsDraft, setMaxHopsDraft] = useState('8');

  const [inboundModalOpen, setInboundModalOpen] = useState(false);
  const [inboundForm, setInboundForm] = useState<InboundFormState>(DEFAULT_INBOUND_FORM);
  const [inboundSaving, setInboundSaving] = useState(false);

  const [outboundModalOpen, setOutboundModalOpen] = useState(false);
  const [outboundForm, setOutboundForm] = useState<OutboundFormState>(DEFAULT_OUTBOUND_FORM);
  const [outboundSaving, setOutboundSaving] = useState(false);

  const applyResponse = useCallback((res: PeersStateResponse) => {
    setData(res);
    setSyncIntervalDraft(res.sync_interval || '15s');
    setMaxHopsDraft(String(res.max_hops || 8));
  }, []);

  const loadPeers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await peersApi.getPeers();
      applyResponse(res);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load peers';
      showNotification(message, 'error');
    } finally {
      setLoading(false);
    }
  }, [applyResponse, showNotification]);

  useEffect(() => {
    void loadPeers();
  }, [loadPeers]);

  const copyText = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showNotification(`${label} copied to clipboard`, 'success');
      } catch {
        showNotification(`Failed to copy ${label.toLowerCase()}`, 'error');
      }
    },
    [showNotification]
  );

  const handleSyncNow = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await peersApi.syncNow();
      applyResponse(res);
      showNotification('Peer links synced', 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Peer sync failed';
      showNotification(message, 'error');
    } finally {
      setSyncing(false);
    }
  }, [applyResponse, showNotification]);

  const handleSaveSettings = useCallback(async () => {
    const parsedHops = Number.parseInt(maxHopsDraft, 10);
    if (!Number.isFinite(parsedHops) || parsedHops < 1 || parsedHops > 32) {
      showNotification('Max hops must be between 1 and 32', 'error');
      return;
    }
    setSavingSettings(true);
    try {
      const res = await peersApi.updateSettings({
        sync_interval: syncIntervalDraft.trim(),
        max_hops: parsedHops,
      });
      applyResponse(res);
      showNotification('Peer mesh settings updated', 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update settings';
      showNotification(message, 'error');
    } finally {
      setSavingSettings(false);
    }
  }, [applyResponse, maxHopsDraft, showNotification, syncIntervalDraft]);

  const openCreateInbound = () => {
    setInboundForm(DEFAULT_INBOUND_FORM);
    setInboundModalOpen(true);
  };

  const openEditInbound = (peer: PeerInboundView) => {
    setInboundForm({
      isEdit: true,
      id: peer.id,
      name: peer.name || '',
      enabled: peer.enabled,
      providers: peer.expose.providers || [],
      accounts: peer.expose.accounts || [],
      excludeAccounts: peer.expose['exclude-accounts'] || [],
      allowTransit: peer.expose['allow-transit'] ?? true,
      shareSessionAffinity: peer.expose['share-session-affinity'] ?? true,
    });
    setInboundModalOpen(true);
  };

  const handleSaveInbound = async () => {
    const id = inboundForm.id.trim();
    if (!id) {
      showNotification('Peer ID is required', 'error');
      return;
    }
    setInboundSaving(true);
    try {
      const res = await peersApi.upsertInbound(id, {
        name: inboundForm.name.trim(),
        enabled: inboundForm.enabled,
        expose: {
          providers: inboundForm.providers,
          accounts: inboundForm.accounts,
          'exclude-accounts': inboundForm.excludeAccounts,
          'allow-transit': inboundForm.allowTransit,
          'share-session-affinity': inboundForm.shareSessionAffinity,
        },
      });
      applyResponse(res.peers);
      setInboundModalOpen(false);
      showNotification(
        inboundForm.isEdit ? `Updated inbound peer "${id}"` : `Created inbound peer "${id}"`,
        'success'
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save inbound peer';
      showNotification(message, 'error');
    } finally {
      setInboundSaving(false);
    }
  };

  const handleRotateInboundToken = (peer: PeerInboundView) => {
    showConfirmation({
      title: `Rotate token for "${peer.name || peer.id}"?`,
      message:
        'The previous peer token will stop working immediately. Update the remote peer with the new token or link bundle.',
      confirmText: 'Rotate token',
      variant: 'danger',
      onConfirm: async () => {
        const res = await peersApi.rotateInboundToken(peer.id);
        applyResponse(res.peers);
        showNotification(`Rotated token for "${peer.id}"`, 'success');
      },
    });
  };

  const handleDeleteInbound = (peer: PeerInboundView) => {
    showConfirmation({
      title: `Remove inbound peer "${peer.name || peer.id}"?`,
      message: 'This peer will no longer be able to route requests through this proxy.',
      confirmText: 'Remove',
      variant: 'danger',
      onConfirm: async () => {
        const res = await peersApi.deleteInbound(peer.id);
        applyResponse(res);
        showNotification(`Removed inbound peer "${peer.id}"`, 'success');
      },
    });
  };

  const handleCopyLinkBundle = (peer: PeerInboundView) => {
    const bundle: PeerLinkBundle = {
      id: peer.id,
      name: peer.name || peer.id,
      url: window.location.origin,
      token: peer.token,
    };
    void copyText(JSON.stringify(bundle, null, 2), 'Link bundle');
  };

  const openCreateOutbound = () => {
    setOutboundForm(DEFAULT_OUTBOUND_FORM);
    setOutboundModalOpen(true);
  };

  const openEditOutbound = (peer: PeerOutboundView) => {
    setOutboundForm({
      isEdit: true,
      id: peer.id,
      name: peer.name || '',
      url: peer.url,
      token: '',
      enabled: peer.enabled,
      priority: String(peer.priority ?? 0),
      proxyUrl: peer.proxy_url || '',
      syncInterval: peer.sync_interval || '',
      bundleDraft: '',
    });
    setOutboundModalOpen(true);
  };

  const handleApplyLinkBundle = () => {
    try {
      const parsed = JSON.parse(outboundForm.bundleDraft) as Partial<PeerLinkBundle>;
      if (!parsed.url || !parsed.token) {
        showNotification('Bundle must include "url" and "token"', 'error');
        return;
      }
      setOutboundForm((prev) => ({
        ...prev,
        id: prev.id || parsed.id || '',
        name: prev.name || parsed.name || '',
        url: parsed.url || prev.url,
        token: parsed.token || prev.token,
      }));
      showNotification('Filled fields from link bundle', 'success');
    } catch {
      showNotification('Invalid link bundle JSON', 'error');
    }
  };

  const handleSaveOutbound = async () => {
    const id = outboundForm.id.trim();
    const url = outboundForm.url.trim();
    if (!id || !url) {
      showNotification('Peer ID and URL are required', 'error');
      return;
    }
    if (!outboundForm.isEdit && !outboundForm.token.trim()) {
      showNotification('Peer token (or remote API key) is required', 'error');
      return;
    }
    setOutboundSaving(true);
    try {
      const priority = Number.parseInt(outboundForm.priority, 10);
      const res = await peersApi.upsertOutbound(id, {
        name: outboundForm.name.trim(),
        url,
        token: outboundForm.token.trim() || undefined,
        enabled: outboundForm.enabled,
        priority: Number.isFinite(priority) ? priority : 0,
        proxy_url: outboundForm.proxyUrl.trim() || undefined,
        sync_interval: outboundForm.syncInterval.trim() || undefined,
      });
      applyResponse(res);
      setOutboundModalOpen(false);
      showNotification(
        outboundForm.isEdit ? `Updated outbound peer "${id}"` : `Connected peer "${id}"`,
        'success'
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save outbound peer';
      showNotification(message, 'error');
    } finally {
      setOutboundSaving(false);
    }
  };

  const handleDeleteOutbound = (peer: PeerOutboundView) => {
    showConfirmation({
      title: `Disconnect peer "${peer.name || peer.id}"?`,
      message: 'Virtual remote accounts learned only from this peer will be removed.',
      confirmText: 'Disconnect',
      variant: 'danger',
      onConfirm: async () => {
        const res = await peersApi.deleteOutbound(peer.id);
        applyResponse(res);
        showNotification(`Disconnected peer "${peer.id}"`, 'success');
      },
    });
  };

  const providerOptions = useMemo(() => {
    const defaults = ['claude', 'codex', 'antigravity', 'gemini', 'vertex', 'copilot', 'xai'];
    const merged = new Set([...(data?.available_providers || []), ...defaults]);
    return Array.from(merged).sort();
  }, [data?.available_providers]);

  if (loading && !data) {
    return (
      <div className={styles.container}>
        <LoadingSpinner />
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <h1 className={styles.title}>Peer Links</h1>
          <p className={styles.subtitle}>
            Link CLIProxyAPI instances across devices without sharing raw upstream credentials.
            Shortest healthy route is chosen automatically, with multi-hop transit and native
            version fallback.
          </p>
        </div>
        <div className={styles.headerActions}>
          <Button variant="secondary" size="sm" onClick={() => void loadPeers()} disabled={loading}>
            <IconRefreshCw size={15} />
            Refresh
          </Button>
          <Button variant="primary" size="sm" onClick={() => void handleSyncNow()} disabled={syncing}>
            <IconSatellite size={15} />
            {syncing ? 'Syncing...' : 'Sync Now'}
          </Button>
        </div>
      </div>

      {data && (
        <div className={styles.summaryStrip}>
          <div className={styles.identityRow}>
            <span>This proxy Server ID:</span>
            <code className={styles.monoCode}>{data.server_id}</code>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void copyText(data.server_id, 'Server ID')}
            >
              <IconCopy size={14} />
              Copy
            </Button>
          </div>
          <div className={styles.settingsInline}>
            <label className={styles.settingField}>
              Sync interval
              <input
                value={syncIntervalDraft}
                onChange={(e) => setSyncIntervalDraft(e.target.value)}
                aria-label="Sync interval"
              />
            </label>
            <label className={styles.settingField}>
              Max hops
              <input
                type="number"
                min={1}
                max={32}
                value={maxHopsDraft}
                onChange={(e) => setMaxHopsDraft(e.target.value)}
                aria-label="Max hops"
              />
            </label>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleSaveSettings()}
              disabled={savingSettings}
            >
              {savingSettings ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </div>
      )}

      <TailscalePeersSection
        onPeersUpdated={(nextPeers) => {
          if (nextPeers) {
            applyResponse(nextPeers);
          } else {
            void loadPeers();
          }
        }}
      />

      <Card
        title="Inbound Peers (Shared from this proxy)"
        extra={
          <Button variant="primary" size="sm" onClick={openCreateInbound}>
            <IconPlus size={15} />
            Add Inbound Peer
          </Button>
        }
      >
        <p className={styles.subtitle} style={{ marginBottom: 12 }}>
          Explicitly pick which providers or individual accounts each remote peer may invoke.
          Default is deny-all.
        </p>
        {!data?.inbound.length ? (
          <EmptyState
            title="No inbound peers configured"
            description="Create an inbound peer to issue a scoped token and choose which providers or accounts to expose."
          />
        ) : (
          <div className={styles.sectionGrid}>
            {data.inbound.map((peer) => (
              <div key={peer.id} className={styles.peerCard}>
                <div className={styles.peerCardHeader}>
                  <div>
                    <div className={styles.peerName}>{peer.name || peer.id}</div>
                    <div className={styles.peerMeta}>ID: {peer.id}</div>
                  </div>
                  <span
                    className={`${styles.badge} ${peer.enabled ? styles.badgeHealthy : styles.badgeDanger}`}
                  >
                    {peer.enabled ? 'Enabled' : 'Disabled'}
                  </span>
                </div>

                <div className={styles.badgeRow}>
                  <span className={`${styles.badge} ${styles.badgeInfo}`}>
                    {peer.exposed_accounts_count} account
                    {peer.exposed_accounts_count === 1 ? '' : 's'} exposed
                  </span>
                  {(peer.expose.providers || []).map((prov) => (
                    <span key={prov} className={styles.badge}>
                      provider:{prov}
                    </span>
                  ))}
                  {(peer.expose.accounts || []).length > 0 && (
                    <span className={styles.badge}>
                      +{peer.expose.accounts?.length} specific account(s)
                    </span>
                  )}
                  <span className={styles.badge}>
                    Transit: {peer.expose['allow-transit'] === false ? 'off' : 'on'}
                  </span>
                </div>

                <div className={styles.peerActions}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleCopyLinkBundle(peer)}
                  >
                    <IconCopy size={14} />
                    Copy Link Bundle
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void copyText(peer.token, 'Peer token')}
                  >
                    Copy Token
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRotateInboundToken(peer)}
                  >
                    Rotate
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => openEditInbound(peer)}>
                    <IconPencil size={14} />
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => handleDeleteInbound(peer)}>
                    <IconTrash2 size={14} />
                    Remove
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card
        title="Outbound Peers (Remote proxies this proxy uses)"
        extra={
          <Button variant="primary" size="sm" onClick={openCreateOutbound}>
            <IconPlus size={15} />
            Connect Outbound Peer
          </Button>
        }
      >
        <p className={styles.subtitle} style={{ marginBottom: 12 }}>
          Connect to another CLIProxyAPI instance. Side-channel sync coordinates quota, backoff, and
          session affinity; incompatible versions fall back automatically to native /v1 endpoints.
        </p>
        {!data?.outbound.length ? (
          <EmptyState
            title="No outbound peers connected"
            description="Paste a link bundle from another CLIProxyAPI instance to route requests through its exposed accounts."
          />
        ) : (
          <div className={styles.sectionGrid}>
            {data.outbound.map((peer) => {
              const modeInfo = formatModeBadge(peer.status?.mode);
              return (
                <div key={peer.id} className={styles.peerCard}>
                  <div className={styles.peerCardHeader}>
                    <div>
                      <div className={styles.peerName}>{peer.name || peer.id}</div>
                      <div className={styles.peerMeta}>{peer.url}</div>
                    </div>
                    <span className={`${styles.badge} ${modeInfo.className}`}>
                      {modeInfo.label}
                    </span>
                  </div>

                  <div className={styles.badgeRow}>
                    <span className={styles.badge}>ID: {peer.id}</span>
                    {peer.status && (
                      <>
                        <span className={`${styles.badge} ${styles.badgeInfo}`}>
                          {peer.status.active_accounts}/{peer.status.exposed_accounts} active
                        </span>
                        {peer.status.rtt_ms ? (
                          <span className={styles.badge}>{peer.status.rtt_ms} ms</span>
                        ) : null}
                        {peer.status.remote_version ? (
                          <span className={styles.badge}>v{peer.status.remote_version}</span>
                        ) : null}
                      </>
                    )}
                    {peer.priority !== 0 && (
                      <span className={styles.badge}>priority:{peer.priority}</span>
                    )}
                  </div>

                  {peer.status?.last_error && (
                    <div className={styles.errorNote}>{peer.status.last_error}</div>
                  )}

                  <div className={styles.peerActions}>
                    <Button variant="ghost" size="sm" onClick={() => openEditOutbound(peer)}>
                      <IconPencil size={14} />
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => handleDeleteOutbound(peer)}>
                      <IconTrash2 size={14} />
                      Disconnect
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card title="Active Mesh Routes">
        <p className={styles.subtitle} style={{ marginBottom: 12 }}>
          Shortest healthy route selected per remote account. Higher-hop paths remain on standby for
          instant failover.
        </p>
        {!data?.routes.length ? (
          <EmptyState
            title="No remote routes discovered"
            description="Routes appear here once an outbound peer exposes at least one account."
          />
        ) : (
          <div className={styles.routesTableWrap}>
            <table className={styles.routesTable}>
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>Account</th>
                  <th>Via Peer</th>
                  <th>Hops</th>
                  <th>Mode</th>
                  <th>Models</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.routes.map((route) => {
                  const modeInfo = formatModeBadge(route.mode);
                  return (
                    <tr key={route.canonical_id}>
                      <td>
                        <span className={styles.badge}>{route.provider}</span>
                      </td>
                      <td>
                        <div>{route.label || route.canonical_id}</div>
                        <div className={styles.peerMeta}>
                          {route.path.length > 0 ? route.path.join(' -> ') : route.origin_server_id}
                        </div>
                      </td>
                      <td>{route.peer_name || route.peer_id}</td>
                      <td>
                        <span className={`${styles.badge} ${styles.badgeInfo}`}>
                          {route.hops} hop{route.hops === 1 ? '' : 's'}
                          {route.hops === 1 ? ' (direct)' : ''}
                        </span>
                        {route.standby_routes > 0 && (
                          <span className={styles.peerMeta}>
                            {' '}
                            +{route.standby_routes} standby
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`${styles.badge} ${modeInfo.className}`}>
                          {modeInfo.label}
                        </span>
                      </td>
                      <td>{route.models_count}</td>
                      <td>
                        {route.backoff_until ? (
                          <span className={`${styles.badge} ${styles.badgeWarning}`}>
                            Backoff until {new Date(route.backoff_until).toLocaleTimeString()}
                          </span>
                        ) : route.available ? (
                          <span className={`${styles.badge} ${styles.badgeHealthy}`}>Ready</span>
                        ) : (
                          <span className={`${styles.badge} ${styles.badgeDanger}`}>
                            Unavailable
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={inboundModalOpen}
        onClose={() => setInboundModalOpen(false)}
        title={inboundForm.isEdit ? `Edit Inbound Peer "${inboundForm.id}"` : 'Add Inbound Peer'}
        width={640}
        footer={
          <div className={styles.modalFooter}>
            <Button variant="secondary" onClick={() => setInboundModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSaveInbound()}
              disabled={inboundSaving}
            >
              {inboundSaving ? 'Saving...' : 'Save Peer'}
            </Button>
          </div>
        }
      >
        <div className={styles.formStack}>
          <div className={styles.securityNotice}>
            Raw OAuth tokens and API keys never leave this proxy. Only the providers or specific
            accounts you select below are exposed to this peer. Leaving everything unchecked denies
            all access.
          </div>

          <Input
            label="Peer ID"
            value={inboundForm.id}
            disabled={inboundForm.isEdit}
            placeholder="e.g. laptop"
            onChange={(e) => setInboundForm((prev) => ({ ...prev, id: e.target.value }))}
          />
          <Input
            label="Display Name (optional)"
            value={inboundForm.name}
            placeholder="e.g. MacBook Pro"
            onChange={(e) => setInboundForm((prev) => ({ ...prev, name: e.target.value }))}
          />

          <div className={styles.toggleRow}>
            <div className={styles.toggleText}>
              <strong>Enabled</strong>
              <span>Allow this peer to authenticate with its issued token.</span>
            </div>
            <ToggleSwitch
              checked={inboundForm.enabled}
              onChange={(checked) => setInboundForm((prev) => ({ ...prev, enabled: checked }))}
            />
          </div>

          <div>
            <span className={styles.fieldLabel}>Expose entire providers</span>
            <div className={styles.checkGrid}>
              {providerOptions.map((prov) => (
                <label key={prov} className={styles.checkItem}>
                  <input
                    type="checkbox"
                    checked={inboundForm.providers.includes(prov)}
                    onChange={() =>
                      setInboundForm((prev) => ({
                        ...prev,
                        providers: toggleItem(prev.providers, prov),
                      }))
                    }
                  />
                  <span>{prov}</span>
                </label>
              ))}
            </div>
          </div>

          {data && data.exposable_accounts.length > 0 && (
            <div>
              <span className={styles.fieldLabel}>
                Or select specific accounts (and optional exclusions)
              </span>
              <div className={styles.accountList}>
                {data.exposable_accounts.map((acct) => {
                  const included = inboundForm.accounts.includes(acct.id);
                  const excluded = inboundForm.excludeAccounts.includes(acct.id);
                  return (
                    <div key={acct.id} className={styles.accountRow}>
                      <label className={styles.accountRowLeft}>
                        <input
                          type="checkbox"
                          checked={included}
                          onChange={() =>
                            setInboundForm((prev) => ({
                              ...prev,
                              accounts: toggleItem(prev.accounts, acct.id),
                            }))
                          }
                        />
                        <span>
                          <strong>[{acct.provider}]</strong> {acct.label}
                          {acct.is_peer ? ` (via ${acct.origin_peer}, ${acct.hops} hop)` : ''}
                        </span>
                      </label>
                      <label className={styles.accountRowLeft}>
                        <input
                          type="checkbox"
                          checked={excluded}
                          onChange={() =>
                            setInboundForm((prev) => ({
                              ...prev,
                              excludeAccounts: toggleItem(prev.excludeAccounts, acct.id),
                            }))
                          }
                        />
                        <span>Exclude</span>
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className={styles.toggleRow}>
            <div className={styles.toggleText}>
              <strong>Allow multi-hop transit</strong>
              <span>Re-export accounts learned from other linked peers to this peer.</span>
            </div>
            <ToggleSwitch
              checked={inboundForm.allowTransit}
              onChange={(checked) =>
                setInboundForm((prev) => ({ ...prev, allowTransit: checked }))
              }
            />
          </div>

          <div className={styles.toggleRow}>
            <div className={styles.toggleText}>
              <strong>Share session affinity</strong>
              <span>Coordinate sticky session bindings across peers via side-channel.</span>
            </div>
            <ToggleSwitch
              checked={inboundForm.shareSessionAffinity}
              onChange={(checked) =>
                setInboundForm((prev) => ({ ...prev, shareSessionAffinity: checked }))
              }
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={outboundModalOpen}
        onClose={() => setOutboundModalOpen(false)}
        title={
          outboundForm.isEdit
            ? `Edit Outbound Peer "${outboundForm.id}"`
            : 'Connect Outbound Peer'
        }
        width={560}
        footer={
          <div className={styles.modalFooter}>
            <Button variant="secondary" onClick={() => setOutboundModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSaveOutbound()}
              disabled={outboundSaving}
            >
              {outboundSaving ? 'Connecting...' : 'Save & Sync'}
            </Button>
          </div>
        }
      >
        <div className={styles.formStack}>
          {!outboundForm.isEdit && (
            <div>
              <span className={styles.fieldLabel}>
                Quick-fill: paste a Link Bundle JSON from the remote proxy
              </span>
              <textarea
                className={styles.textarea}
                placeholder='{"id":"papa","name":"Home Server","url":"http://papa:8317","token":"cpapeer_..."}'
                value={outboundForm.bundleDraft}
                onChange={(e) =>
                  setOutboundForm((prev) => ({ ...prev, bundleDraft: e.target.value }))
                }
              />
              <div style={{ marginTop: 6 }}>
                <Button variant="secondary" size="sm" onClick={handleApplyLinkBundle}>
                  Fill from Link Bundle
                </Button>
              </div>
            </div>
          )}

          <Input
            label="Peer ID"
            value={outboundForm.id}
            disabled={outboundForm.isEdit}
            placeholder="e.g. papa"
            onChange={(e) => setOutboundForm((prev) => ({ ...prev, id: e.target.value }))}
          />
          <Input
            label="Display Name (optional)"
            value={outboundForm.name}
            placeholder="e.g. Home Server"
            onChange={(e) => setOutboundForm((prev) => ({ ...prev, name: e.target.value }))}
          />
          <Input
            label="Remote Proxy URL"
            value={outboundForm.url}
            placeholder="http://papa:8317"
            onChange={(e) => setOutboundForm((prev) => ({ ...prev, url: e.target.value }))}
          />
          <Input
            label={
              outboundForm.isEdit
                ? 'Peer Token (leave blank to keep existing)'
                : 'Peer Token (or legacy API key)'
            }
            type="password"
            value={outboundForm.token}
            placeholder="cpapeer_..."
            onChange={(e) => setOutboundForm((prev) => ({ ...prev, token: e.target.value }))}
          />
          <Input
            label="Tie-breaker Priority (optional, hop count always wins)"
            type="number"
            value={outboundForm.priority}
            onChange={(e) => setOutboundForm((prev) => ({ ...prev, priority: e.target.value }))}
          />
          <Input
            label="Proxy URL Override (optional)"
            value={outboundForm.proxyUrl}
            placeholder="socks5://..."
            onChange={(e) => setOutboundForm((prev) => ({ ...prev, proxyUrl: e.target.value }))}
          />

          <div className={styles.toggleRow}>
            <div className={styles.toggleText}>
              <strong>Enabled</strong>
              <span>Sync and route traffic through this remote proxy.</span>
            </div>
            <ToggleSwitch
              checked={outboundForm.enabled}
              onChange={(checked) => setOutboundForm((prev) => ({ ...prev, enabled: checked }))}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
