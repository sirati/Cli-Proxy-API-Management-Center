import { IconExternalLink } from '@/components/ui/icons';
import type { RemoteOAuthRuntimeStatus } from '@/services/api/oauth';
import { resolveRemoteOAuthSetupLinks } from '../remoteOAuthSetupLinks';
import { CopyButton } from './CopyButton';
import styles from './RemoteOAuthSetupLinks.module.scss';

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
