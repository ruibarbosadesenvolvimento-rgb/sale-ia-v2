const mockPrisma: any = {
  $transaction: jest.fn(),
  socialPostJob: { findMany: jest.fn(), updateMany: jest.fn() },
  socialPost: { update: jest.fn() },
  socialPublishLog: { create: jest.fn() },
};
const mockAdapter: any = { platform: 'TIKTOK', integration: 'AVAILABLE', publish: jest.fn(), reconcile: jest.fn() };
const mockGetSocialPublisher = jest.fn((..._args: any[]) => mockAdapter as any);

jest.mock('@prisma/client', () => ({ PrismaClient: jest.fn(() => mockPrisma) }));
jest.mock('../src/modules/social-media-factory/publisher.registry', () => ({
  getSocialPublisher: (...args: any[]) => mockGetSocialPublisher(...args),
}));

import { reconcilePostingJobs } from '../src/modules/social-media-factory/reconciler';

const staleJob: any = {
  id: 'job-1', postId: 'post-1', status: 'PROCESSING',
  updatedAt: new Date(Date.now() - 20 * 60 * 1000),
  externalPostId: 'remote-1', publishedUrl: 'https://example.test/post',
  post: { id: 'post-1', platform: 'TIKTOK' },
  socialAccount: { id: 'account-1', platform: 'TIKTOK' },
};

describe('social posting stale-job reconciliation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.socialPostJob.findMany.mockResolvedValue([{ ...staleJob }]);
    mockPrisma.socialPostJob.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.socialPost.update.mockResolvedValue({});
    mockPrisma.socialPublishLog.create.mockResolvedValue({});
    mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(mockPrisma));
    mockAdapter.reconcile.mockResolvedValue('PUBLISHED');
    mockGetSocialPublisher.mockReturnValue(mockAdapter);
  });

  it('marks a stale job as published only after provider confirmation', async () => {
    await expect(reconcilePostingJobs()).resolves.toEqual({ checked: 1, changed: 1 });
    expect(mockAdapter.reconcile).toHaveBeenCalledWith({ post: staleJob.post, account: staleJob.socialAccount });
    expect(mockPrisma.socialPostJob.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'job-1', status: 'PROCESSING', updatedAt: staleJob.updatedAt }),
      data: expect.objectContaining({ status: 'PUBLISHED', lockedAt: null }),
    }));
    expect(mockPrisma.socialPost.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'post-1' }, data: expect.objectContaining({ status: 'PUBLISHED' }),
    }));
  });

  it('does not count or overwrite a job changed by another worker', async () => {
    mockPrisma.socialPostJob.updateMany.mockResolvedValue({ count: 0 });
    await expect(reconcilePostingJobs()).resolves.toEqual({ checked: 1, changed: 0 });
    expect(mockPrisma.socialPost.update).not.toHaveBeenCalled();
    expect(mockPrisma.socialPublishLog.create).not.toHaveBeenCalled();
  });

  it('blocks automatic retry when delivery cannot be verified', async () => {
    mockAdapter.reconcile.mockResolvedValue('UNKNOWN');
    await expect(reconcilePostingJobs()).resolves.toEqual({ checked: 1, changed: 0 });
    expect(mockPrisma.socialPostJob.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'job-1', status: 'PROCESSING' }),
      data: expect.objectContaining({ lockedAt: expect.any(Date) }),
    }));
    expect(mockPrisma.socialPost.update).not.toHaveBeenCalled();
  });

  it('moves jobs without provider reconciliation to manual review', async () => {
    mockGetSocialPublisher.mockReturnValue({ ...mockAdapter, reconcile: undefined } as any);
    const job = { ...staleJob, externalPostId: null };
    mockPrisma.socialPostJob.findMany.mockResolvedValue([job]);
    await expect(reconcilePostingJobs()).resolves.toEqual({ checked: 1, changed: 1 });
    expect(mockPrisma.socialPostJob.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'UNKNOWN_DELIVERY', lockedAt: null }),
    }));
  });
});
