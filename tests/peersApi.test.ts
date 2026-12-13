import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { apiClient } from '@/services/api/client';
import { peersApi } from '@/services/api/peers';

const spies: Array<{ mockRestore(): void }> = [];
const mock = (method: 'get' | 'put' | 'post' | 'delete', value: unknown = {}) => {
  const spy = spyOn(apiClient, method).mockResolvedValue(value as never);
  spies.push(spy);
  return spy;
};

afterEach(() => spies.splice(0).forEach((spy) => spy.mockRestore()));

describe('peersApi v8 management contract', () => {
  test('calls the expected peer management endpoints', async () => {
    const get = mock('get', { server_id: 'srv-1', inbound: [], outbound: [], routes: [] });
    const put = mock('put', { peers: { server_id: 'srv-1' }, token: 'cpapeer_123' });
    const post = mock('post', { server_id: 'srv-1' });
    const del = mock('delete', { server_id: 'srv-1' });

    await peersApi.getPeers();
    expect(get).toHaveBeenCalledWith('/peers');

    await peersApi.updateSettings({ sync_interval: '10s', max_hops: 6 });
    expect(put).toHaveBeenCalledWith('/peers/settings', { sync_interval: '10s', max_hops: 6 });

    await peersApi.upsertInbound('my laptop', {
      name: 'MacBook',
      enabled: true,
      expose: { providers: ['claude'], 'allow-transit': true },
    });
    expect(put).toHaveBeenCalledWith('/peers/inbound/my%20laptop', {
      name: 'MacBook',
      enabled: true,
      expose: { providers: ['claude'], 'allow-transit': true },
    });

    await peersApi.rotateInboundToken('laptop');
    expect(post).toHaveBeenCalledWith('/peers/inbound/laptop/rotate-token');

    await peersApi.deleteInbound('laptop');
    expect(del).toHaveBeenCalledWith('/peers/inbound/laptop');

    await peersApi.upsertOutbound('papa', {
      url: 'http://papa:8317',
      token: 'cpapeer_abc',
      priority: 10,
    });
    expect(put).toHaveBeenCalledWith('/peers/outbound/papa', {
      url: 'http://papa:8317',
      token: 'cpapeer_abc',
      priority: 10,
    });

    await peersApi.deleteOutbound('papa');
    expect(del).toHaveBeenCalledWith('/peers/outbound/papa');

    await peersApi.syncNow();
    expect(post).toHaveBeenCalledWith('/peers/sync');
  });
});
