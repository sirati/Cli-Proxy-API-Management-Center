/**
 * Routing board view model.
 *
 * CPA schedules in strict priority tiers: the highest priority with an available credential
 * serves a request. Within that tier, `routing.claude-weekly-reset-first` runs the unified
 * dual-window (weekly + 5-hour) quota-paced scheduler for Claude, Codex, and Antigravity
 * (independently per Antigravity gemini and 3p bucket), while `routing.strategy` handles
 * providers or credentials without a running weekly window. When `routing.session-affinity`
 * is enabled, existing sessions stay pinned to their bound credential while new unbound
 * sessions follow the live scheduler.
 */

import type { AuthFileCooldownSnapshot } from './authFile';
import type { RoutingStrategy } from './visualConfig';

export type { RoutingStrategy };

export const ROUTING_STRATEGIES: readonly RoutingStrategy[] = [
  'round-robin',
  'weighted-round-robin',
  'fill-first',
];

export type SessionAffinityRebindOn = 'any' | 'quota' | 'never';

export const SESSION_AFFINITY_REBIND_OPTIONS: readonly SessionAffinityRebindOn[] = [
  'any',
  'quota',
  'never',
];

/** v8 `api-keys.<family>` lists whose keys schedule one by one. */
export const ROUTING_KEY_FAMILIES = [
  'gemini',
  'interactions',
  'codex',
  'meta',
  'xai',
  'claude',
  'vertex',
] as const;

export type RoutingKeyFamily = (typeof ROUTING_KEY_FAMILIES)[number];

export const ROUTING_COMPAT_FAMILY = 'openai-compatibility';

export type RoutingMemberKind = 'apiKey' | 'compat' | 'credential';

export type RoutingMemberLocation =
  | {
      kind: 'apiKey';
      family: RoutingKeyFamily;
      groupIndex: number;
      keyIndex: number;
      /** Identity check before writing: positions are only valid for the document they came from. */
      identity: string | null;
    }
  | {
      kind: 'compat';
      groupIndex: number;
      name: string;
      keys: { apiKey: string; proxyUrl: string }[];
    }
  | { kind: 'credential'; name: string };

/** Where a member's callable models come from. */
export type RoutingModelSource =
  /** Configured model list (alias, or name), already final. */
  | { type: 'list'; models: string[] }
  /** No configured list: CPA registers the channel's built-in models. */
  | { type: 'channel'; channel: string }
  /** Credentials: the registry's live list from `/credentials/models`. */
  | { type: 'credential'; name: string }
  /** Nothing is registered (for example an OpenAI-compatible provider without models). */
  | { type: 'none' };

export interface RoutingWeightSlot {
  /** Position of the key inside its member. */
  index: number;
  /** Absent weight: CPA runs the key as 1. */
  weight: number | null;
  /** Masked key or credential label, for display only. */
  label: string;
}

export interface RoutingMember {
  key: string;
  kind: RoutingMemberKind;
  /** Brand or credential type, for icons and labels. */
  family: string;
  name: string;
  detail: string;
  /** Stable backend auth index(es) for matching live runtime routing telemetry. */
  authIndex?: string | null;
  authIndexes?: string[];
  priority: number;
  weights: RoutingWeightSlot[];
  /** Keys the member schedules; a keyless OpenAI-compatible provider still schedules one. */
  keyCount: number;
  disabled: boolean;
  /** Runtime-only credentials have no file to store a priority in. */
  locked: boolean;
  prefix: string;
  excludedModels: string[];
  modelSource: RoutingModelSource;
  /** Credentials only. */
  unavailable: boolean;
  cooldowns: AuthFileCooldownSnapshot | null;
  location: RoutingMemberLocation;
}

export interface RoutingSettings {
  strategy: RoutingStrategy;
  claudeWeeklyResetFirst: boolean;
  sessionAffinity: boolean;
  sessionAffinityTTL: string;
  sessionAffinitySubagents: boolean;
  sessionAffinityRebindOn: SessionAffinityRebindOn;
  requestRetry: number;
  /** 0 tries every available credential. */
  maxRetryCredentials: number;
}

export interface RoutingBoard {
  members: RoutingMember[];
  settings: RoutingSettings;
  forceModelPrefix: boolean;
}

export interface RoutingTier {
  /** Stable while members move, so a tier keeps its identity. */
  id: string;
  memberKeys: string[];
}

export interface RoutingDraft {
  /** Highest priority first. */
  tiers: RoutingTier[];
  /** Per member key, one entry per weight slot. */
  weights: Record<string, (number | null)[]>;
  settings: RoutingSettings;
}

/** A dragged member lands in a tier as a peer, or in the gap before tier `index`. */
export type RoutingDropTarget = { kind: 'tier'; tierId: string } | { kind: 'gap'; index: number };

/** Known model lists, filled in as they load. */
export interface RoutingModelCatalog {
  channels: Record<string, string[] | null>;
  credentials: Record<string, string[] | null>;
}

export type RoutingChange =
  | { kind: 'priority'; memberKey: string; from: number; to: number }
  | { kind: 'weight'; memberKey: string; index: number; from: number | null; to: number | null }
  | {
      kind: 'setting';
      field: keyof RoutingSettings;
      from: RoutingSettings[keyof RoutingSettings];
      to: RoutingSettings[keyof RoutingSettings];
    };

export interface RoutingPlan {
  changes: RoutingChange[];
  priorities: Record<string, number>;
  weights: Record<string, Partial<Record<number, number | null>>>;
  settings: Partial<RoutingSettings>;
}

/* ---------------------------------------------------------------------------------------------
 * Live runtime routing telemetry from GET /v8/management/routing/live
 * ------------------------------------------------------------------------------------------- */

export interface LiveRoutingPolicy {
  strategy: RoutingStrategy | string;
  claude_weekly_reset_first: boolean;
  weekly_cohort_max_spread_hours: number;
  session_affinity: boolean;
  session_affinity_ttl?: string;
  session_affinity_subagents: boolean;
  session_affinity_rebind_on?: SessionAffinityRebindOn | string;
  session_affinity_rebind_on_models?: string[];
  outage_hold_enabled: boolean;
  outage_hold_disabled_providers?: string[];
  outage_hold_max_backoff?: string;
  request_retry: number;
  max_retry_credentials: number;
  weekly_starters?: Record<string, string>;
  agy_usage_polling: boolean;
}

export interface LiveSessionBindingItem {
  session_id: string;
  display_id: string;
  last_used_at: string;
  expires_at: string;
}

export interface LiveAuthSessionBindings {
  auth_id: string;
  auth_index: string;
  auth_name: string;
  count: number;
  last_used_at?: string;
  sessions?: LiveSessionBindingItem[];
}

export interface LiveSessionAffinitySummary {
  total_active: number;
  by_auth_index: Record<string, LiveAuthSessionBindings>;
}

export interface LiveOutageBackoff {
  auth_index: string;
  model: string;
  interval_ms: number;
  next_retry_in_ms: number;
  waiting: number;
  probing: boolean;
}

export interface LiveCredentialStatus {
  auth_id: string;
  auth_index: string;
  auth_name: string;
  provider: string;
  active_sessions: number;
  free_tier?: boolean;
  credit_gate_held?: boolean;
  routing_stopped?: boolean;
  subscription_lapsed?: boolean;
  quarantined_until?: string;
  outage_backoff_count?: number;
  outage_backoff_until?: string;
}

export interface LiveMemberQuotaState {
  bucket: string;
  observed_at?: string;
  exhausted?: boolean;
  weekly_running: boolean;
  weekly_reset_at?: string;
  weekly_remaining?: number;
  weekly_delta_hours?: number;
  in_weekly_cohort: boolean;
  has_five_hour: boolean;
  five_hour_running: boolean;
  five_hour_reset_at?: string;
  five_hour_remaining?: number;
  burn_rate_per_hour?: number;
  target_rate_per_hour?: number;
  pacing_rho?: number;
  pending_start?: boolean;
  unstarted_five_hour?: boolean;
  tiny_headroom_scaled?: boolean;
  finishing_soon_boosted?: boolean;
  u_deadline?: number;
  m_5h?: number;
  score?: number;
  fable_reserved?: boolean;
  free_tier?: boolean;
}

export type LiveRoutingMemberState =
  | 'next'
  | 'cohort'
  | 'serving_strategy'
  | 'deferred_cohort'
  | 'open_weekly'
  | 'fable_reserved'
  | 'free_tier_deferred'
  | 'standby_tier'
  | 'outage_backoff'
  | 'cooling'
  | 'exhausted'
  | 'credit_gate'
  | 'quarantined'
  | 'unavailable'
  | 'weight_zero'
  | 'routing_stopped'
  | 'subscription_lapsed'
  | 'ineligible'
  | 'disabled';

export interface LiveRoutingMember {
  auth_id: string;
  auth_index: string;
  auth_name: string;
  email?: string;
  provider: string;
  priority: number;
  weight: number;
  state: LiveRoutingMemberState | string;
  rank?: number;
  reason?: string;
  retry_at?: string;
  retry_after_seconds?: number;
  active_sessions: number;
  share_percent?: number | null;
  pending_five_hour_starter_at?: string;
  quota?: LiveMemberQuotaState;
}

export interface LiveRoutingPool {
  id: string;
  provider: string;
  providers?: string[];
  bucket?: string;
  label: string;
  model?: string;
  sample_model?: string;
  scheduler_mode: 'weekly_5h_paced' | 'strategy_fallback' | string;
  fallback_strategy: RoutingStrategy | string;
  active_priority?: number | null;
  min_weekly_reset_at?: string;
  cohort_cutoff_at?: string;
  free_tier_preferred?: boolean;
  next_auth_id?: string;
  next_auth_index?: string;
  next_auth_name?: string;
  total_active_sessions: number;
  members: LiveRoutingMember[];
}

export interface LiveRoutingSnapshot {
  observed_at: string;
  policy: LiveRoutingPolicy;
  session_affinity: LiveSessionAffinitySummary;
  outage_backoffs: LiveOutageBackoff[];
  credentials_by_index: Record<string, LiveCredentialStatus>;
  pools: LiveRoutingPool[];
  model_route?: LiveRoutingPool | null;
}

export type RouteMemberState =
  | 'next'
  | 'cohort'
  | 'serving'
  | 'deferred_cohort'
  | 'open_weekly'
  | 'fable_reserved'
  | 'free_tier_deferred'
  | 'excluded'
  | 'cooling'
  | 'outage_backoff'
  | 'quarantined'
  | 'credit_gate'
  | 'exhausted'
  | 'routing_stopped'
  | 'subscription_lapsed'
  | 'blocked'
  | 'unknown'
  | 'ineligible'
  | 'disabled';

export type RouteTierState = 'active' | 'standby' | 'skipped' | 'cooling' | 'unknown';

export interface RouteMember {
  key: string;
  state: RouteMemberState;
  /** Share of the tier's traffic in percent; null when the strategy has no fixed split. */
  share: number | null;
  /** Exact live backend telemetry for this member when available. */
  live?: LiveRoutingMember | null;
  /** Live credential runtime status (sticky sessions, outage/quarantine/credit-gate). */
  statusDetail?: LiveCredentialStatus | null;
}

export interface RouteTier {
  tierId: string;
  state: RouteTierState;
  members: RouteMember[];
  schedulerMode?: 'weekly_5h_paced' | 'strategy_fallback' | string;
  nextAuthName?: string;
  freeTierPreferred?: boolean;
}

export interface RoutePreview {
  tiers: RouteTier[];
  hasActive: boolean;
  /** True when the preview reflects exact live backend routing state for the current view. */
  isLive?: boolean;
}
