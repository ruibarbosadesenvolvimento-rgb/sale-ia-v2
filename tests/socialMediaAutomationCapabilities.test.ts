import { getSocialMediaRequirements } from '../src/modules/social-media-factory/automation-capabilities';

describe('social automation media requirements', () => {
  it('does not require generated media or public media hosting for text-capable channels', () => {
    expect(getSocialMediaRequirements(['FACEBOOK', 'GOOGLE_BUSINESS'])).toEqual({
      needsImage: false, needsVideo: false, needsPublicMedia: false, needsYoutubeHostAllowlist: false,
    });
  });

  it('requires images for Instagram and Pinterest', () => {
    expect(getSocialMediaRequirements(['INSTAGRAM', 'PINTEREST'])).toMatchObject({
      needsImage: true, needsVideo: false, needsPublicMedia: true, needsYoutubeHostAllowlist: false,
    });
  });

  it('requires video rendering for TikTok and YouTube, with a host allowlist only for YouTube', () => {
    expect(getSocialMediaRequirements(['TIKTOK'])).toMatchObject({
      needsImage: false, needsVideo: true, needsPublicMedia: true, needsYoutubeHostAllowlist: false,
    });
    expect(getSocialMediaRequirements(['YOUTUBE'])).toMatchObject({
      needsImage: false, needsVideo: true, needsPublicMedia: true, needsYoutubeHostAllowlist: true,
    });
  });
});
