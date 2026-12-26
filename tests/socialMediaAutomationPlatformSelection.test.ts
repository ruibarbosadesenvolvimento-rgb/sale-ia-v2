import { resolveAutomationPlatforms } from '../src/modules/social-media-factory/social-media-factory.automation';

describe('social automation platform selection', () => {
  it('preserves legacy all-platform behavior when no selection was saved', () => {
    expect(resolveAutomationPlatforms({})).toEqual([
      'INSTAGRAM', 'FACEBOOK', 'TIKTOK', 'YOUTUBE', 'GOOGLE_BUSINESS', 'PINTEREST'
    ]);
  });

  it('uses only selected supported platforms and removes duplicates', () => {
    expect(resolveAutomationPlatforms({ autoPublishPlatforms: ['instagram', 'FACEBOOK', 'INSTAGRAM', 'UNKNOWN'] }))
      .toEqual(['INSTAGRAM', 'FACEBOOK']);
  });

  it('returns no channels for an explicitly empty selection', () => {
    expect(resolveAutomationPlatforms({ autoPublishPlatforms: [] })).toEqual([]);
  });
});
