const mockPrisma: any = {};
jest.mock('@prisma/client', () => ({ PrismaClient: jest.fn(() => mockPrisma) }));
jest.mock('../src/modules/social-media-factory/social-media-factory.oauth', () => ({
  getValidSocialAccessToken: jest.fn(),
}));

import { shouldMarkYouTubeSyntheticMedia } from '../src/modules/social-media-factory/social-media-factory.publisher';

describe('YouTube synthetic media metadata', () => {
  it('marks media only when the post explicitly records AI-generated media', () => {
    expect(shouldMarkYouTubeSyntheticMedia({ aiGeneratedMedia: true })).toBe(true);
    expect(shouldMarkYouTubeSyntheticMedia({ aiGeneratedMedia: false })).toBe(false);
    expect(shouldMarkYouTubeSyntheticMedia({})).toBe(false);
    expect(shouldMarkYouTubeSyntheticMedia(null)).toBe(false);
  });
});
