import { shouldStartLegacySocialMediaFactoryScheduler } from '../src/modules/social-media-factory/social-media-factory.scheduler';

describe('Social Media Factory scheduler mode selection', () => {
  it('starts the legacy scheduler when it is enabled and the independent worker is inactive', () => {
    expect(shouldStartLegacySocialMediaFactoryScheduler({
      SOCIAL_MEDIA_FACTORY_ENABLED: 'true',
      SOCIAL_POSTING_ENGINE_ENABLED: 'false',
      SOCIAL_POSTING_SCHEDULER_ENABLED: 'false',
      SOCIAL_POSTING_WORKER_ENABLED: 'false',
    })).toBe(true);
  });

  it('skips the legacy scheduler when the independent posting worker and scheduler are active', () => {
    expect(shouldStartLegacySocialMediaFactoryScheduler({
      SOCIAL_MEDIA_FACTORY_ENABLED: 'true',
      SOCIAL_POSTING_ENGINE_ENABLED: 'true',
      SOCIAL_POSTING_SCHEDULER_ENABLED: 'true',
      SOCIAL_POSTING_WORKER_ENABLED: 'true',
    })).toBe(false);
  });

  it('does not start either scheduler when the legacy feature flag is disabled', () => {
    expect(shouldStartLegacySocialMediaFactoryScheduler({
      SOCIAL_MEDIA_FACTORY_ENABLED: 'false',
      SOCIAL_POSTING_ENGINE_ENABLED: 'true',
      SOCIAL_POSTING_SCHEDULER_ENABLED: 'true',
      SOCIAL_POSTING_WORKER_ENABLED: 'true',
    })).toBe(false);
  });
});
