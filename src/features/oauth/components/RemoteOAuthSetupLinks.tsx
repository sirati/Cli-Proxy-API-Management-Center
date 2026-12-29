import { IconExternalLink } from '@/components/ui/icons';
import type {
  RemoteOAuthRuntimeStatus,
  RemoteOAuthSetupLink,
} from '@/services/api/oauth';
import { CopyButton } from './CopyButton';
import styles from './RemoteOAuthSetupLinks.module.scss';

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

export function RemoteOAuthSetupLinks({
  status,
  copyLabel = 'Copy link',
}: {
  status: Pick<RemoteOAuthRuntimeStatus, 'setup_links' | 'funnel_error' | 'node_id'> | null | undefined;
  copyLabel?: string;
}) {
  const links = resolveRemoteOAuthSetupLinks(status);
  if (links.length === 0) return null;

  return (
    <div className={styles.linksRow}>
      {links.map((link) => (
        <div key={link.url} className={styles.linkGroup}>
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.linkButton}
          >
            <span>{link.label}</span>
            <IconExternalLink size={13} aria-hidden="true" />
          </a>
          <CopyButton value={link.url} label={copyLabel} />
        </div>
      ))}
    </div>
  );
}
