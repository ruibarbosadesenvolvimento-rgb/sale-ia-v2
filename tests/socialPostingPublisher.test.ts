const mockPrisma: any = {
  socialPost: { findUnique: jest.fn() },
  socialAccount: { findUnique: jest.fn() },
};
const mockGetValidSocialAccessToken = jest.fn();

jest.mock('@prisma/client', () => ({ PrismaClient: jest.fn(() => mockPrisma) }));
jest.mock('../src/modules/social-media-factory/social-media-factory.oauth', () => ({
  getValidSocialAccessToken: (...args: any[]) => mockGetValidSocialAccessToken(...args),
}));

import { publishSocialPostForAccount } from '../src/modules/social-media-factory/social-media-factory.publisher';

describe('explicit social account isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.socialPost.findUnique.mockResolvedValue({
      id: 'post-1',
      workspaceId: 'workspace-1',
      platform: 'FACEBOOK',
      workspace: { active: true },
    });
  });

  it('rejects an account from a different workspace before reading credentials or publishing', async () => {
    mockPrisma.socialAccount.findUnique.mockResolvedValue({
      id: 'account-2',
      workspaceId: 'workspace-2',
      platform: 'FACEBOOK',
      status: 'CONNECTED',
      accessTokenEncrypted: 'encrypted-placeholder',
    });

    await expect(publishSocialPostForAccount('post-1', 'account-2'))
      .rejects.toMatchObject({ kind: 'PERMANENT' });
    expect(mockGetValidSocialAccessToken).not.toHaveBeenCalled();
  });

  it('rejects an account for a different platform in the same workspace', async () => {
    mockPrisma.socialAccount.findUnique.mockResolvedValue({
      id: 'account-2',
      workspaceId: 'workspace-1',
      platform: 'INSTAGRAM',
      status: 'CONNECTED',
      accessTokenEncrypted: 'encrypted-placeholder',
    });

    await expect(publishSocialPostForAccount('post-1', 'account-2'))
      .rejects.toMatchObject({ kind: 'PERMANENT' });
    expect(mockGetValidSocialAccessToken).not.toHaveBeenCalled();
  });
});
