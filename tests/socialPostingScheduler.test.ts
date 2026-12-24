const mockPrisma: any = { socialPostJob: { findMany: jest.fn() } };
const mockQueueAdd = jest.fn().mockResolvedValue({ id: 'queue-job' });
const mockQueueClose = jest.fn().mockResolvedValue(undefined);
const mockRedisQuit = jest.fn().mockResolvedValue(undefined);

jest.mock('@prisma/client', () => ({ PrismaClient: jest.fn(() => mockPrisma) }));
jest.mock('ioredis', () => ({ __esModule: true, default: jest.fn(() => ({ quit: mockRedisQuit })) }));
jest.mock('bullmq', () => ({ Queue: jest.fn(() => ({ add: mockQueueAdd, close: mockQueueClose })) }));

import { closePostingQueue, enqueueEligiblePostingJobs, localWallTimeToDate, wallClockParts } from '../src/modules/social-media-factory/posting.scheduler';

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

  it('uses a stable BullMQ jobId for each durable database job', async () => {
    process.env.SOCIAL_POSTING_ENGINE_ENABLED = 'true';
    process.env.SOCIAL_POSTING_SCHEDULER_ENABLED = 'true';
    mockPrisma.socialPostJob.findMany.mockResolvedValue([{ id: 'job-1' }, { id: 'job-2' }]);
    await expect(enqueueEligiblePostingJobs()).resolves.toBe(2);
    expect(mockQueueAdd).toHaveBeenNthCalledWith(1, 'publish', { jobId: 'job-1' }, expect.objectContaining({ jobId: 'social-post-job-1', attempts: 1 }));
    expect(mockQueueAdd).toHaveBeenNthCalledWith(2, 'publish', { jobId: 'job-2' }, expect.objectContaining({ jobId: 'social-post-job-2', attempts: 1 }));
  });
});
