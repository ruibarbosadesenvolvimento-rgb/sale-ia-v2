export type SocialAutomationChannel = 'INSTAGRAM' | 'FACEBOOK' | 'TIKTOK' | 'YOUTUBE' | 'GOOGLE_BUSINESS' | 'PINTEREST';

export function getSocialMediaRequirements(platforms: readonly string[]) {
  const selected = new Set(platforms);
  const needsImage = ['INSTAGRAM', 'PINTEREST'].some(platform => selected.has(platform));
  const needsVideo = ['TIKTOK', 'YOUTUBE'].some(platform => selected.has(platform));
  return {
    needsImage,
    needsVideo,
    needsPublicMedia: needsImage || needsVideo,
    needsYoutubeHostAllowlist: selected.has('YOUTUBE'),
  };
}
