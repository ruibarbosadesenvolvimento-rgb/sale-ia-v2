const mockPublishForAccount = jest.fn();
const mockReconcileForAccount = jest.fn();
jest.mock('../src/modules/social-media-factory/social-media-factory.publisher', () => ({
  publishSocialPostForAccount: (...args: any[]) => mockPublishForAccount(...args),
  reconcileSocialPostForAccount: (...args: any[]) => mockReconcileForAccount(...args),
}));

import { getSocialPublisher, socialPublisherRegistry } from '../src/modules/social-media-factory/publisher.registry';

describe('social publisher registry', () => {
  beforeEach(() => jest.clearAllMocks());

  it('registers all six existing adapters and passes the explicit account ID', async () => {
    const platforms = ['FACEBOOK', 'INSTAGRAM', 'TIKTOK', 'YOUTUBE', 'GOOGLE_BUSINESS', 'PINTEREST'];
    expect(platforms.every(platform => socialPublisherRegistry.has(platform as any))).toBe(true);
    mockPublishForAccount.mockResolvedValue({ status: 'PUBLISHED', message: 'ok' });
    const adapter = getSocialPublisher('FACEBOOK')!;
    await adapter.publish({ post: { id: 'post-1' } as any, account: { id: 'account-1' } as any });
    expect(mockPublishForAccount).toHaveBeenCalledWith('post-1', 'account-1');
  });

  it.each(['LINKEDIN', 'WHATSAPP'])('returns INTEGRATION_REQUIRED for %s', async platform => {
    const adapter = getSocialPublisher(platform)!;
    expect(adapter.integration).toBe('REQUIRED');
    await expect(adapter.publish({ post: {} as any, account: {} as any })).rejects.toMatchObject({ kind: 'INTEGRATION_REQUIRED' });
  });
});
