/**
 * OAuth and device-code login API
 */

import { apiClient } from './client';
import {
  isManagementOAuthProviderKey,
  normalizeManagementOAuthProviderKey,
} from '@/utils/providerKeys';

export type BuiltInOAuthProvider =
  | 'codex'
  | 'anthropic'
  | 'antigravity'
  | 'google-ultra'
  | 'kimi'
  | 'kimi-ai'
  | 'xai'
  | 'devin'
  | 'meta'
  | 'copilot';

export interface OAuthStartResponse {
  url: string;
  state?: string;
  user_code?: string;
  flow?: string;
  expires_in?: number;
}

export interface OAuthCallbackResponse {
  status: 'ok';
}

export interface OAuthCancelResponse {
  status: 'ok';
  cancelled: boolean;
}

export type RemoteOAuthInviteStatus =
  | 'pending'
  | 'active'
  | 'completed'
  | 'cancelled'
  | 'expired';

export interface RemoteOAuthSetupLink {
  label: string;
  url: string;
}

export interface RemoteOAuthRuntimeStatus {
  enabled: boolean;
  listen: string;
  listener_active: boolean;
  listener_addr?: string;
  listener_error?: string;
  public_base_url?: string;
  tailscale_funnel: boolean;
  tailscale_funnel_port?: number;
  tailscale_state?: string;
  dns_name?: string;
  node_id?: string;
  https_ready: boolean;
  funnel_capable: boolean;
  funnel_active: boolean;
  cert_ready?: boolean;
  cert_provisioning?: boolean;
  cert_error?: string;
  funnel_error?: string;
  setup_links?: RemoteOAuthSetupLink[];
  ready: boolean;
}

export interface RemoteOAuthInvite {
  id: string;
  path: string;
  url?: string;
  code?: string;
  provider: string;
  provider_label: string;
  domain?: string;
  mode: 'create' | 'relogin';
  target_auth_id?: string;
  target_hint?: string;
  note?: string;
  status: RemoteOAuthInviteStatus;
  created_at: string;
  expires_at: string;
  verified_at?: string;
  completed_at?: string;
  cancelled_at?: string;
  attempts: number;
  verified_count: number;
  last_error?: string;
  completed_auth_id?: string;
  oauth_flow?: string;
}

export interface CreateRemoteOAuthInvitePayload {
  provider?: string;
  domain?: string;
  proxy_url?: string;
  target_auth_id?: string;
  auth_index?: string;
  ttl_seconds?: number;
  note?: string;
}

export interface RemoteOAuthInviteListResponse {
  status: RemoteOAuthRuntimeStatus;
  invites: RemoteOAuthInvite[];
}

export interface RemoteOAuthInviteResponse {
  status: RemoteOAuthRuntimeStatus;
  invite: RemoteOAuthInvite;
}

export interface CancelRemoteOAuthInviteResponse {
  status: 'ok';
  invite: RemoteOAuthInvite;
}

const WEBUI_SUPPORTED = new Set<string>([
  'codex',
  'claude',
  'antigravity',
  'google-ultra',
  'xai',
  'devin',
]);

const normalizeProviderForManagementPath = (provider: string): string => {
  const key = normalizeManagementOAuthProviderKey(provider);
  if (!isManagementOAuthProviderKey(key)) {
    throw new Error('Invalid OAuth provider');
  }
  return key === 'anthropic' ? 'claude' : key;
};

export interface OAuthStartOptions {
  /**
   * Session-only proxy for this login and the credential it produces. The backend accepts it
   * only in a POST body; blank values keep the original GET request.
   */
  proxyUrl?: string;
}

export interface SiwcBindResponse {
  status: 'ok';
  url: string;
  state: string;
  flow: 'siwc_bind';
  expires_in: number;
}

export const oauthApi = {
  startSiwcBind: (name: string, signal?: AbortSignal) =>
    apiClient.post<SiwcBindResponse>('/oauth/siwc/bind', { name }, signal ? { signal } : undefined),

  startAuth: (provider: string, signal?: AbortSignal, options: OAuthStartOptions = {}) => {
    const providerKey = normalizeProviderForManagementPath(provider);
    const params: Record<string, string | boolean> = { provider: providerKey };
    if (WEBUI_SUPPORTED.has(providerKey)) {
      params.is_webui = true;
    }
    const proxyUrl = options.proxyUrl?.trim();
    if (proxyUrl) {
      // The backend rejects proxy_url in the query string, so everything moves to the body.
      return apiClient.post<OAuthStartResponse>(
        '/oauth/auth-url',
        { ...params, proxy_url: proxyUrl },
        signal ? { signal } : undefined
      );
    }
    return apiClient.get<OAuthStartResponse>('/oauth/auth-url', {
      params,
      ...(signal ? { signal } : {}),
    });
  },

  getAuthStatus: (state: string, signal?: AbortSignal) =>
    apiClient.get<{ status: 'ok' | 'wait' | 'error'; error?: string }>(`/oauth/status`, {
      params: { state },
      ...(signal ? { signal } : {}),
    }),

  cancelSession: (state: string, signal?: AbortSignal) =>
    apiClient.delete<OAuthCancelResponse>('/oauth/session', {
      params: { state },
      ...(signal ? { signal } : {}),
    }),

  submitCallback: (provider: string, redirectUrl: string, signal?: AbortSignal) => {
    const providerKey = normalizeProviderForManagementPath(provider);
    return apiClient.post<OAuthCallbackResponse>(
      '/oauth/callback',
      { provider: providerKey, redirect_url: redirectUrl },
      signal ? { signal } : undefined
    );
  },

  getRemoteStatus: (signal?: AbortSignal) =>
    apiClient.get<RemoteOAuthRuntimeStatus>(
      '/oauth/remote-invites/status',
      signal ? { signal } : undefined
    ),

  listRemoteInvites: (signal?: AbortSignal) =>
    apiClient.get<RemoteOAuthInviteListResponse>(
      '/oauth/remote-invites',
      signal ? { signal } : undefined
    ),

  createRemoteInvite: (payload: CreateRemoteOAuthInvitePayload, signal?: AbortSignal) => {
    const body: CreateRemoteOAuthInvitePayload = { ...payload };
    if (body.provider?.trim()) {
      body.provider = normalizeProviderForManagementPath(body.provider);
    }
    if (body.proxy_url !== undefined) {
      const trimmed = body.proxy_url.trim();
      if (trimmed) {
        body.proxy_url = trimmed;
      } else {
        delete body.proxy_url;
      }
    }
    return apiClient.post<RemoteOAuthInviteResponse>(
      '/oauth/remote-invites',
      body,
      signal ? { signal } : undefined
    );
  },

  getRemoteInvite: (id: string, signal?: AbortSignal) =>
    apiClient.get<RemoteOAuthInviteResponse>(
      `/oauth/remote-invites/${encodeURIComponent(id)}`,
      signal ? { signal } : undefined
    ),

  cancelRemoteInvite: (id: string, signal?: AbortSignal) =>
    apiClient.delete<CancelRemoteOAuthInviteResponse>(
      `/oauth/remote-invites/${encodeURIComponent(id)}`,
      signal ? { signal } : undefined
    ),
};

/** Start and cleanup must use the same connection, even after the dialog closes. */
export function captureSiwcBindingApi() {
  const client = apiClient.captureConnection();
  return {
    start: (name: string) => client.post<SiwcBindResponse>('/oauth/siwc/bind', { name }),
    cancel: (state: string) => client.delete('/oauth/session', { params: { state } }),
  };
}
