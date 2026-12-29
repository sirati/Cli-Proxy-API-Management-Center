import type {
  RemoteOAuthRuntimeStatus,
  RemoteOAuthSetupLink,
} from '@/services/api/oauth';

const URL_PATTERN = /https:\/\/[^\s),;]+/g;

/**
 * Resolves actionable confirmation/setup links from structured backend metadata
 * or falls back to extracting https:// URLs embedded in funnel_error.
 */
export function resolveRemoteOAuthSetupLinks(
  status: Pick<RemoteOAuthRuntimeStatus, 'setup_links' | 'funnel_error' | 'node_id'> | null | undefined
): RemoteOAuthSetupLink[] {
  if (!status) return [];
  const seen = new Set<string>();
  const out: RemoteOAuthSetupLink[] = [];

  const push = (label: string, rawUrl: string) => {
    const url = rawUrl.trim().replace(/[.)]+$/, '');
    if (!/^https:\/\//i.test(url) || seen.has(url)) return;
    seen.add(url);
    out.push({ label: label.trim() || url, url });
  };

  if (Array.isArray(status.setup_links)) {
    for (const item of status.setup_links) {
      if (item && typeof item.url === 'string') {
        push(typeof item.label === 'string' ? item.label : item.url, item.url);
      }
    }
  }

  if (out.length === 0 && typeof status.funnel_error === 'string' && status.funnel_error) {
    const matches = status.funnel_error.match(URL_PATTERN) ?? [];
    for (const raw of matches) {
      const cleaned = raw.replace(/[.)]+$/, '');
      const label = cleaned.includes('/f/funnel')
        ? 'Confirm Tailscale Funnel'
        : cleaned.includes('/admin/dns')
          ? 'Open Tailscale DNS settings'
          : cleaned.includes('/admin/acls')
            ? 'Open Tailscale ACL settings'
            : 'Open confirmation link';
      push(label, cleaned);
    }
  }

  return out;
}
