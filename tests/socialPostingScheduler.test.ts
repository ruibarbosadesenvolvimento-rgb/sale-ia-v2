const mockPrisma: any = { socialPostJob: { findMany: jest.fn() }, socialBrand: { findMany: jest.fn() } };
const mockCreatePostingDraft = jest.fn();
const mockRegeneratePostingDraft = jest.fn();
const mockQueueAdd = jest.fn().mockResolvedValue({ id: 'queue-job' });
const mockQueueClose = jest.fn().mockResolvedValue(undefined);
const mockRedisQuit = jest.fn().mockResolvedValue(undefined);

jest.mock('@prisma/client', () => ({ PrismaClient: jest.fn(() => mockPrisma) }));
jest.mock('ioredis', () => ({ __esModule: true, default: jest.fn(() => ({ quit: mockRedisQuit })) }));
jest.mock('bullmq', () => ({ Queue: jest.fn(() => ({ add: mockQueueAdd, close: mockQueueClose })) }));
jest.mock('../src/modules/social-media-factory/posting.service', () => ({
  createPostingDraft: (...args: any[]) => mockCreatePostingDraft(...args),
  regeneratePostingDraft: (...args: any[]) => mockRegeneratePostingDraft(...args),
}));

import { closePostingQueue, enqueueEligiblePostingJobs, generateScheduledBrandDrafts, localWallTimeToDate, wallClockParts } from '../src/modules/social-media-factory/posting.scheduler';

describe('social posting scheduler and BullMQ idempotency', () => {
  const previous = {
    engine: process.env.SOCIAL_POSTING_ENGINE_ENABLED,
    scheduler: process.env.SOCIAL_POSTING_SCHEDULER_ENABLED,
  };

  afterAll(async () => {
    if (previous.engine === undefined) delete process.env.SOCIAL_POSTING_ENGINE_ENABLED;
    else process.env.SOCIAL_POSTING_ENGINE_ENABLED = previous.engine;
    if (previous.scheduler === undefined) delete process.env.SOCIAL_POSTING_SCHEDULER_ENABLED;
    else process.env.SOCIAL_POSTING_SCHEDULER_ENABLED = previous.scheduler;
    await closePostingQueue();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not query the database or create Redis connections while disabled', async () => {
    delete process.env.SOCIAL_POSTING_ENGINE_ENABLED;
    delete process.env.SOCIAL_POSTING_SCHEDULER_ENABLED;
    await expect(enqueueEligiblePostingJobs()).resolves.toBe(0);
    expect(mockPrisma.socialPostJob.findMany).not.toHaveBeenCalled();
  });

  it('converts configured brand wall-clock slots into the requested timezone', () => {
    const instant = localWallTimeToDate('2026-07-15', '12:00', 'America/Sao_Paulo');
    expect(instant.toISOString()).toBe('2026-07-15T15:00:00.000Z');
    expect(wallClockParts(instant, 'America/Sao_Paulo')).toMatchObject({ date: '2026-07-15', time: '12:00' });
  });

  it('creates five daily drafts for every selected platform, not one platform per time slot', async () => {
    process.env.SOCIAL_POSTING_ENGINE_ENABLED = 'true';
    process.env.SOCIAL_POSTING_SCHEDULER_ENABLED = 'true';
    const accounts = [
      { id: 'instagram-1', platform: 'INSTAGRAM' },
      { id: 'instagram-duplicate', platform: 'INSTAGRAM' },
      { id: 'facebook-1', platform: 'FACEBOOK' },
      { id: 'tiktok-1', platform: 'TIKTOK' },
    ];
    mockPrisma.socialBrand.findMany.mockResolvedValue([{
      id: 'brand-1',
      active: true,
      timezone: 'America/Sao_Paulo',
      publicationSettings: JSON.stringify({
        enabled: true,
        times: ['09:00', '11:30', '14:00', '16:30', '19:00'],
        postsPerDay: 5,
        platforms: ['INSTAGRAM', 'FACEBOOK', 'TIKTOK'],
      }),
      products: [],
      workspace: { timezone: 'America/Sao_Paulo', accounts },
    }]);
    mockCreatePostingDraft.mockImplementation(async input => ({
      job: { id: 'job-' + input.socialAccountId + '-' + input.idempotencyKey, post: { caption: '' }, status: 'DRAFT' },
      reused: false,
    }));
    mockRegeneratePostingDraft.mockResolvedValue({});

    const slots = [
      '2026-07-15T12:00:00.000Z',
      '2026-07-15T14:30:00.000Z',
      '2026-07-15T17:00:00.000Z',
      '2026-07-15T19:30:00.000Z',
      '2026-07-15T22:00:00.000Z',
    ];
    for (const slot of slots) {
      await expect(generateScheduledBrandDrafts(new Date(slot))).resolves.toBe(3);
    }

    expect(mockCreatePostingDraft).toHaveBeenCalledTimes(15);
    expect(mockRegeneratePostingDraft).toHaveBeenCalledTimes(15);
    for (const platform of ['INSTAGRAM', 'FACEBOOK', 'TIKTOK']) {
      const accountIds = mockCreatePostingDraft.mock.calls
        .filter(([input]) => input.socialAccountId.startsWith(platform.toLowerCase()))
        .map(([input]) => input.socialAccountId);
      expect(accountIds).toHaveLength(5);
    }
    expect(mockCreatePostingDraft).not.toHaveBeenCalledWith(expect.objectContaining({ socialAccountId: 'instagram-duplicate' }));
  });

  it('uses a stable BullMQ jobId for each durable database job', async () => {
    process.env.SOCIAL_POSTING_ENGINE_ENABLED = 'true';
    process.env.SOCIAL_POSTING_SCHEDULER_ENABLED = 'true';
    mockPrisma.socialPostJob.findMany.mockResolvedValue([{ id: 'job-1' }, { id: 'job-2' }]);
    await expect(enqueueEligiblePostingJobs()).resolves.toBe(2);
    expect(mockQueueAdd).toHaveBeenNthCalledWith(1, 'publish', { jobId: 'job-1' }, expect.objectContaining({ jobId: 'social-post-job-1', attempts: 1 }));
    expect(mockQueueAdd).toHaveBeenNthCalledWith(2, 'publish', { jobId: 'job-2' }, expect.objectContaining({ jobId: 'social-post-job-2', attempts: 1 }));
  });
});
