const mockPrisma: any = {
  $transaction: jest.fn(),
  socialBrand: { findUnique: jest.fn(), create: jest.fn(), upsert: jest.fn() },
  socialAccount: { findUnique: jest.fn(), upsert: jest.fn() },
  socialProduct: { findUnique: jest.fn() },
  socialPost: { create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  socialPostJob: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  socialPublishLog: { create: jest.fn() },
  socialPostMetric: { create: jest.fn() },
};

jest.mock('@prisma/client', () => ({ PrismaClient: jest.fn(() => mockPrisma) }));

const mockAdapter = { platform: 'FACEBOOK', integration: 'AVAILABLE', publish: jest.fn(), reconcile: undefined };
const mockGetSocialPublisher = jest.fn((..._args: any[]) => mockAdapter);
jest.mock('../src/modules/social-media-factory/publisher.registry', () => ({ getSocialPublisher: (...args: any[]) => mockGetSocialPublisher(...args) }));
jest.mock('../src/modules/social-media-factory/angle-selector', () => ({ selectAngle: jest.fn().mockResolvedValue({ angle: 'EDUCATIONAL', basis: 'ROTATION', observations: 0, engagementRate: null }) }));
jest.mock('../src/modules/social-media-factory/creative-generator', () => ({ generateCreative: jest.fn().mockResolvedValue({ title: 'Draft', caption: 'Uma legenda neutra.', hashtags: [], contentType: 'TEXT', claimsUsed: [], provider: 'gemini', model: 'gemini-test', fallback: false }) }));

import {
  approvePostingJob, createPostingDraft, hashPostContent, processPostingJob,
  regeneratePostingDraft, retryDelayMs, resolveUnknownDelivery, stablePostContent, updatePostingDraft,
} from '../src/modules/social-media-factory/posting.service';
import { classifyHttpFailure, SocialPublisherError, transportFailure } from '../src/modules/social-media-factory/publisher.interface';

const post = {
  id: 'post-1', workspaceId: 'workspace-1', platform: 'FACEBOOK', contentType: 'TEXT',
  title: 'Title', caption: 'Approved caption', hashtags: '#brand', mediaUrls: null,
  linkUrl: null, status: 'APPROVED', publishedAt: null, externalPostId: null,
  publishedUrl: null, lastError: null,
};

let job: any;
let dbPost: any;

function preparePostingJob(status = 'APPROVED') {
  dbPost = { ...post };
  job = {
    id: 'job-1', brandId: 'brand-1', productId: null, socialAccountId: 'account-1',
    postId: post.id, idempotencyKey: 'idempotency-key-1', status, angle: 'EDUCATIONAL',
    contentHash: hashPostContent(dbPost), approvedContent: stablePostContent(dbPost),
    approvedAt: new Date(), approvedBy: 'operator', attempts: 0, maxAttempts: 3,
    nextAttemptAt: null, lockedAt: null, externalPostId: null, publishedUrl: null,
    post: dbPost,
    socialAccount: { id: 'account-1', workspaceId: 'workspace-1', platform: 'FACEBOOK', status: 'CONNECTED' },
  };
  mockPrisma.socialPostJob.findUnique.mockImplementation(async () => ({ ...job, post: dbPost, socialAccount: job.socialAccount }));
  mockPrisma.socialPostJob.updateMany.mockImplementation(async ({ where, data }: any) => {
    if (job.id !== where.id || job.status !== where.status) return { count: 0 };
    if (where.attempts !== undefined && job.attempts !== where.attempts) return { count: 0 };
    const increment = data.attempts?.increment || 0;
    const update = { ...data };
    delete update.attempts;
    Object.assign(job, update);
    if (increment) job.attempts += increment;
    return { count: 1 };
  });
  mockPrisma.socialPost.updateMany.mockImplementation(async ({ where, data }: any) => {
    const allowed = where.status?.in || [where.status];
    if (where.id !== dbPost.id || !allowed.includes(dbPost.status)) return { count: 0 };
    Object.assign(dbPost, data);
    return { count: 1 };
  });
  mockPrisma.socialPost.update.mockImplementation(async ({ data }: any) => Object.assign(dbPost, data));
  mockPrisma.socialPostJob.update.mockImplementation(async ({ data }: any) => Object.assign(job, data));
  mockPrisma.socialPublishLog.create.mockResolvedValue({ id: 'log-1' });
  mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(mockPrisma));
}

describe('Social Auto Post Engine safety and state', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAdapter.publish.mockResolvedValue({ status: 'PUBLISHED', externalPostId: 'remote-1', message: 'published' });
    mockGetSocialPublisher.mockReturnValue(mockAdapter as any);
  });

  it('uses database idempotency to return the existing job for a repeated key', async () => {
    mockPrisma.socialPostJob.findUnique.mockResolvedValue({ id: 'existing-job', post: { id: 'existing-post' } });
    const result = await createPostingDraft({ brandId: 'brand-1', socialAccountId: 'account-1', idempotencyKey: 'idempotency-key-1', caption: 'Draft' });
    expect(result.reused).toBe(true);
    expect(result.job.id).toBe('existing-job');
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('locks concurrent deliveries atomically and publishes only once', async () => {
    preparePostingJob();
    const results = await Promise.all([processPostingJob('job-1'), processPostingJob('job-1')]);
    expect(mockAdapter.publish).toHaveBeenCalledTimes(1);
    expect(results.filter(result => result.status === 'PUBLISHED')).toHaveLength(1);
    expect(job.attempts).toBe(1);
  });

  it('blocks TikTok delivery unless explicit consent was recorded during approval', async () => {
    preparePostingJob();
    dbPost.platform = 'TIKTOK';
    job.socialAccount.platform = 'TIKTOK';
    dbPost.metadata = null;
    job.approvedContent = stablePostContent(dbPost);
    job.contentHash = hashPostContent(dbPost);
    await expect(processPostingJob('job-1')).resolves.toEqual({ status: 'NOT_CLAIMED' });
    expect(job.status).toBe('PERMANENT');
    expect(dbPost.status).toBe('PERMANENT');
    expect(mockAdapter.publish).not.toHaveBeenCalled();
  });

  it('does not re-send PROCESSING or UNKNOWN_DELIVERY jobs', async () => {
    preparePostingJob('PROCESSING');
    await expect(processPostingJob('job-1')).resolves.toEqual({ status: 'NOT_CLAIMED' });
    job.status = 'UNKNOWN_DELIVERY';
    await expect(processPostingJob('job-1')).resolves.toEqual({ status: 'NOT_CLAIMED' });
    expect(mockAdapter.publish).not.toHaveBeenCalled();
  });

  it('records a timeout as UNKNOWN_DELIVERY and never retries it automatically', async () => {
    preparePostingJob();
    mockAdapter.publish.mockRejectedValueOnce(new SocialPublisherError('UNKNOWN_DELIVERY', 'request timed out'));
    await expect(processPostingJob('job-1')).resolves.toEqual({ status: 'UNKNOWN_DELIVERY' });
    expect(job.status).toBe('UNKNOWN_DELIVERY');
    expect(job.nextAttemptAt).toBeNull();
    await expect(processPostingJob('job-1')).resolves.toEqual({ status: 'NOT_CLAIMED' });
    expect(mockAdapter.publish).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403])('treats HTTP %s as permanent and does not retry it', async status => {
    preparePostingJob();
    expect(classifyHttpFailure(status)).toBe('PERMANENT');
    mockAdapter.publish.mockRejectedValueOnce(new SocialPublisherError('PERMANENT', `HTTP ${status}`, status));
    await expect(processPostingJob('job-1')).resolves.toEqual({ status: 'PERMANENT' });
    expect(job.status).toBe('PERMANENT');
    expect(job.nextAttemptAt).toBeNull();
  });

  it('schedules transient failures with bounded backoff and a finite attempt cap', async () => {
    preparePostingJob();
    mockAdapter.publish.mockRejectedValueOnce(new SocialPublisherError('TRANSIENT', 'HTTP 503', 503));
    await expect(processPostingJob('job-1')).resolves.toEqual({ status: 'TRANSIENT' });
    expect(job.nextAttemptAt).toBeInstanceOf(Date);
    expect(job.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    expect(retryDelayMs(99)).toBeLessThanOrEqual(30 * 60 * 1000);

    job.status = 'TRANSIENT';
    job.attempts = 2;
    job.nextAttemptAt = null;
    mockAdapter.publish.mockRejectedValueOnce(new SocialPublisherError('TRANSIENT', 'HTTP 503', 503));
    await expect(processPostingJob('job-1')).resolves.toEqual({ status: 'PERMANENT' });
  });

  it('keeps approval content immutable and refuses regeneration or edits after approval', async () => {
    preparePostingJob('DRAFT');
    job.approvedAt = null;
    mockPrisma.socialPostJob.updateMany.mockImplementation(async ({ where, data }: any) => {
      if (job.status !== where.status) return { count: 0 };
      Object.assign(job, data);
      return { count: 1 };
    });
    await approvePostingJob('job-1', 'operator');
    const approvedHash = job.contentHash;
    await expect(regeneratePostingDraft('job-1')).rejects.toThrow('APPROVED_CONTENT_IMMUTABLE');
    await expect(updatePostingDraft('job-1', { caption: 'silent rewrite' })).rejects.toThrow('APPROVED_CONTENT_IMMUTABLE');
    expect(job.contentHash).toBe(approvedHash);
    expect(dbPost.caption).toBe('Approved caption');
  });

  it('requires and records explicit TikTok consent before approval', async () => {
    preparePostingJob('DRAFT');
    dbPost.platform = 'TIKTOK';
    job.socialAccount.platform = 'TIKTOK';
    job.approvedAt = null;
    await expect(approvePostingJob('job-1', 'operator')).rejects.toThrow('TIKTOK_EXPLICIT_CONSENT_REQUIRED');
    await approvePostingJob('job-1', 'operator', { tiktokConsent: true });
    expect(JSON.parse(dbPost.metadata).tiktokConsentAt).toBeTruthy();
    expect(job.status).toBe('APPROVED');
  });


  it('does not update the post or write a reconciliation log when the compare-and-set loses a race', async () => {
    preparePostingJob('UNKNOWN_DELIVERY');
    mockPrisma.socialPostJob.findUnique.mockResolvedValue({ ...job, post: dbPost });
    mockPrisma.socialPostJob.updateMany.mockResolvedValue({ count: 0 });
    await expect(resolveUnknownDelivery({
      jobId: 'job-1',
      delivered: true,
      evidence: 'Provider dashboard confirms the post exists.',
      externalPostId: 'remote-1',
    })).rejects.toThrow('JOB_NOT_AWAITING_RECONCILIATION');
    expect(mockPrisma.socialPost.update).not.toHaveBeenCalled();
    expect(mockPrisma.socialPublishLog.create).not.toHaveBeenCalled();
  });

  it('records only published evidence and distinguishes failure classes', async () => {
    expect(classifyHttpFailure(503)).toBe('TRANSIENT');
    expect(classifyHttpFailure(408)).toBe('UNKNOWN_DELIVERY');
    expect(classifyHttpFailure(400)).toBe('PERMANENT');
    expect(transportFailure(new Error('AbortError: timeout')).kind).toBe('UNKNOWN_DELIVERY');
  });
});
