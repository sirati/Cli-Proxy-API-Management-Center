import { describe, expect, spyOn, test } from 'bun:test';
import { apiClient } from '@/services/api/client';
import { oauthApi } from '@/services/api/oauth';
import { resolveRemoteOAuthSetupLinks } from '@/features/oauth/components/RemoteOAuthSetupLinks';

describe('Remote OAuth async handoff API contract', () => {
  test('reads runtime listener and Tailscale Funnel status', async () => {
    const response = {
      enabled: true,
      listen: '127.0.0.1:8319',
      listener_active: true,
      public_base_url: 'https://cliproxy.tail.ts.net',
      tailscale_funnel: true,
      tailscale_funnel_port: 443,
      https_ready: true,
      funnel_capable: true,
      funnel_active: true,
      ready: true,
    };
    const get = spyOn(apiClient, 'get').mockResolvedValue(response);
    try {
      expect(await oauthApi.getRemoteStatus()).toEqual(response);
      expect(get).toHaveBeenCalledWith('/oauth/remote-invites/status', undefined);
    } finally {
      get.mockRestore();
    }
  });

  test('normalizes anthropic to claude and strips blank proxy_url on create', async () => {
    const post = spyOn(apiClient, 'post').mockResolvedValue({ invite: { id: 'abc' }, status: {} });
    try {
      await oauthApi.createRemoteInvite({
        provider: 'anthropic',
        proxy_url: '   ',
        ttl_seconds: 3600,
        note: 'Work account',
      });
      expect(post).toHaveBeenCalledWith(
        '/oauth/remote-invites',
        {
          provider: 'claude',
          ttl_seconds: 3600,
          note: 'Work account',
        },
        undefined
      );
    } finally {
      post.mockRestore();
    }
  });

  test('supports targeted credential relogin without specifying provider', async () => {
    const post = spyOn(apiClient, 'post').mockResolvedValue({ invite: { id: 'def' }, status: {} });
    try {
      await oauthApi.createRemoteInvite({
        target_auth_id: 'antigravity-user@example.com.json',
        auth_index: 'idx-1',
        ttl_seconds: 86400,
      });
      expect(post).toHaveBeenCalledWith(
        '/oauth/remote-invites',
        {
          target_auth_id: 'antigravity-user@example.com.json',
          auth_index: 'idx-1',
          ttl_seconds: 86400,
        },
        undefined
      );
    } finally {
      post.mockRestore();
    }
  });

  test('lists, polls, and revokes invites by ID', async () => {
    const signal = new AbortController().signal;
    const get = spyOn(apiClient, 'get').mockResolvedValue({});
    const remove = spyOn(apiClient, 'delete').mockResolvedValue({ status: 'ok' });
    try {
      await oauthApi.listRemoteInvites(signal);
      expect(get).toHaveBeenCalledWith('/oauth/remote-invites', { signal });

      await oauthApi.getRemoteInvite('12345678-1234-4123-8123-123456789abc', signal);
      expect(get).toHaveBeenCalledWith(
        '/oauth/remote-invites/12345678-1234-4123-8123-123456789abc',
        { signal }
      );

      await oauthApi.cancelRemoteInvite('12345678-1234-4123-8123-123456789abc', signal);
      expect(remove).toHaveBeenCalledWith(
        '/oauth/remote-invites/12345678-1234-4123-8123-123456789abc',
        { signal }
      );
    } finally {
      get.mockRestore();
      remove.mockRestore();
    }
  });

  test('resolves structured setup_links and falls back to URLs inside funnel_error', () => {
    expect(
      resolveRemoteOAuthSetupLinks({
        setup_links: [
          {
            label: 'Confirm Tailscale Funnel for this node',
            url: 'https://login.tailscale.com/f/funnel?node=nT2XdTttEF11CNTRL',
          },
        ],
      })
    ).toEqual([
      {
        label: 'Confirm Tailscale Funnel for this node',
        url: 'https://login.tailscale.com/f/funnel?node=nT2XdTttEF11CNTRL',
      },
    ]);

    expect(
      resolveRemoteOAuthSetupLinks({
        funnel_error:
          'Tailscale Funnel is not enabled for this node. Enable Funnel at https://login.tailscale.com/f/funnel?node=nT2XdTttEF11CNTRL.',
      })
    ).toEqual([
      {
        label: 'Confirm Tailscale Funnel',
        url: 'https://login.tailscale.com/f/funnel?node=nT2XdTttEF11CNTRL',
      },
    ]);
  });
});
