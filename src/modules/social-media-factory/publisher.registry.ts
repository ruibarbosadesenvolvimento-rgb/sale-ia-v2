import { publishSocialPostForAccount, reconcileSocialPostForAccount } from './social-media-factory.publisher';
import { SocialPlatform, SocialPublisherAdapter, SocialPublisherError } from './publisher.interface';

function existing(platform: SocialPlatform): SocialPublisherAdapter {
  return {
    platform,
    integration: 'AVAILABLE',
    async publish({ post, account }) {
      const result = await publishSocialPostForAccount(post.id, account.id);
      if (result.status === 'DRY_RUN') throw new SocialPublisherError('INTEGRATION_REQUIRED', 'Dry-run is not a successful publication.');
      return { status: result.status, externalPostId: result.externalPostId, publishedUrl: result.publishedUrl, message: result.message };
    },
    reconcile: platform === 'TIKTOK'
      ? ({ post, account }) => reconcileSocialPostForAccount(post.id, account.id)
      : undefined,
  };
}

function integrationStub(platform: 'LINKEDIN' | 'WHATSAPP'): SocialPublisherAdapter {
  return {
    platform,
    integration: 'REQUIRED',
    async publish() {
      throw new SocialPublisherError('INTEGRATION_REQUIRED', `${platform} publishing integration is not implemented.`);
    },
  };
}

export const socialPublisherRegistry: ReadonlyMap<SocialPlatform, SocialPublisherAdapter> = new Map([
  ...(['FACEBOOK', 'INSTAGRAM', 'TIKTOK', 'YOUTUBE', 'GOOGLE_BUSINESS', 'PINTEREST'] as const).map(platform => [platform, existing(platform)] as const),
  ['LINKEDIN', integrationStub('LINKEDIN')],
  ['WHATSAPP', integrationStub('WHATSAPP')],
]);

export function getSocialPublisher(platform: string): SocialPublisherAdapter | undefined {
  return socialPublisherRegistry.get(platform as SocialPlatform);
}
