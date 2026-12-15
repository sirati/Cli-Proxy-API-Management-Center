import { apiClient } from './client';

export interface PeerExposeConfig {
  providers?: string[];
  accounts?: string[];
  'exclude-accounts'?: string[];
  'allow-transit'?: boolean;
  'share-session-affinity'?: boolean;
}

export interface PeerInboundView {
  id: string;
  name?: string;
  enabled: boolean;
  token: string;
  expose: PeerExposeConfig;
  exposed_accounts_count: number;
}

export interface PeerLinkStatus {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  healthy: boolean;
  mode: 'side-channel' | 'side-channel-poll' | 'native-fallback' | 'disconnected' | string;
  remote_server_id?: string;
  remote_version?: string;
  capabilities?: string[];
  priority?: number;
  rtt_ms?: number;
  exposed_accounts: number;
  active_accounts: number;
  last_sync_at?: string;
  last_error?: string;
  consecutive_failures?: number;
}

export interface PeerOutboundView {
  id: string;
  name?: string;
  enabled: boolean;
  url: string;
  has_token: boolean;
  token_preview?: string;
  proxy_url?: string;
  priority: number;
  sync_interval?: string;
  fallback_models?: string[];
  status?: PeerLinkStatus;
}

export interface PeerRouteView {
  canonical_id: string;
  auth_id: string;
  provider: string;
  label: string;
  origin_server_id: string;
  peer_id: string;
  peer_name: string;
  hops: number;
  path: string[];
  mode: string;
  available: boolean;
  models_count: number;
  standby_routes: number;
  backoff_until?: string;
}

export interface ExposableAccountView {
  id: string;
  provider: string;
  label: string;
  is_peer: boolean;
  hops: number;
  origin_peer?: string;
  disabled: boolean;
  models_count: number;
}

export interface PeersStateResponse {
  server_id: string;
  sync_interval: string;
  max_hops: number;
  inbound: PeerInboundView[];
  outbound: PeerOutboundView[];
  routes: PeerRouteView[];
  exposable_accounts: ExposableAccountView[];
  available_providers: string[];
}

export interface UpsertInboundPeerPayload {
  name?: string;
  enabled?: boolean;
  token?: string;
  expose: PeerExposeConfig;
}

export interface UpsertOutboundPeerPayload {
  name?: string;
  url: string;
  token?: string;
  enabled?: boolean;
  proxy_url?: string;
  priority?: number;
  sync_interval?: string;
  fallback_models?: string[];
}

export interface UpsertInboundPeerResponse {
  peers: PeersStateResponse;
  token: string;
}

export interface PeerLinkBundle {
  id?: string;
  name?: string;
  url: string;
  token: string;
}

export interface TailscaleDevice {
  node_id: string;
  hostname: string;
  dns_name: string;
  tailscale_ips: string[];
  os?: string;
  online: boolean;
  active?: boolean;
}

export type TailscalePairState =
  | 'idle'
  | 'waiting_for_peer'
  | 'incoming_request'
  | 'verify_code'
  | 'waiting_for_confirm'
  | 'paired'
  | 'cancelled'
  | 'failed';

export interface TailscalePairSessionView {
  peer_node_id: string;
  peer_name: string;
  peer_ip: string;
  peer_dns?: string;
  peer_url?: string;
  state: TailscalePairState;
  sas_code?: string;
  local_confirmed: boolean;
  remote_confirmed: boolean;
  expose_providers?: string[];
  last_error?: string;
  expires_at: string;
}

export interface TailscalePeerDiscoveryView {
  node_id: string;
  hostname: string;
  dns_name: string;
  display_name: string;
  ip: string;
  tailscale_ips: string[];
  os?: string;
  online: boolean;
  cliproxy_detected: boolean;
  remote_server_id?: string;
  peer_url: string;
  already_paired: boolean;
  paired_outbound_id?: string;
  paired_inbound_id?: string;
  pair_session?: TailscalePairSessionView;
}

export interface TailscalePeersResponse {
  enabled: boolean;
  backend_state?: string;
  error?: string;
  peer_port: number;
  self?: TailscaleDevice;
  peers: TailscalePeerDiscoveryView[];
  sessions?: TailscalePairSessionView[];
}

export interface TailscalePairStartResponse {
  session: TailscalePairSessionView;
}

export interface TailscalePairConfirmResponse {
  session: TailscalePairSessionView;
  peers?: PeersStateResponse;
}

export const peersApi = {
  getPeers: (): Promise<PeersStateResponse> => apiClient.get('/peers'),

  updateSettings: (payload: { sync_interval?: string; max_hops?: number }): Promise<PeersStateResponse> =>
    apiClient.put('/peers/settings', payload),

  upsertInbound: (id: string, payload: UpsertInboundPeerPayload): Promise<UpsertInboundPeerResponse> =>
    apiClient.put(`/peers/inbound/${encodeURIComponent(id)}`, payload),

  rotateInboundToken: (id: string): Promise<UpsertInboundPeerResponse> =>
    apiClient.post(`/peers/inbound/${encodeURIComponent(id)}/rotate-token`),

  deleteInbound: (id: string): Promise<PeersStateResponse> =>
    apiClient.delete(`/peers/inbound/${encodeURIComponent(id)}`),

  upsertOutbound: (id: string, payload: UpsertOutboundPeerPayload): Promise<PeersStateResponse> =>
    apiClient.put(`/peers/outbound/${encodeURIComponent(id)}`, payload),

  deleteOutbound: (id: string): Promise<PeersStateResponse> =>
    apiClient.delete(`/peers/outbound/${encodeURIComponent(id)}`),

  syncNow: (): Promise<PeersStateResponse> => apiClient.post('/peers/sync'),

  getTailscalePeers: (): Promise<TailscalePeersResponse> => apiClient.get('/peers/tailscale'),

  startTailscalePair: (
    peerNodeId: string,
    exposeProviders?: string[]
  ): Promise<TailscalePairStartResponse> =>
    apiClient.post('/peers/tailscale/pair/start', {
      peer_node_id: peerNodeId,
      ...(exposeProviders && exposeProviders.length > 0
        ? { expose_providers: exposeProviders }
        : {}),
    }),

  confirmTailscalePair: (peerNodeId: string): Promise<TailscalePairConfirmResponse> =>
    apiClient.post('/peers/tailscale/pair/confirm', { peer_node_id: peerNodeId }),

  cancelTailscalePair: (peerNodeId: string): Promise<{ status: string }> =>
    apiClient.post('/peers/tailscale/pair/cancel', { peer_node_id: peerNodeId }),
};
