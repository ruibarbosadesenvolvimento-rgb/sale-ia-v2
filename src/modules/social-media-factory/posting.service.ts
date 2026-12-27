import { createHash } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { getSocialPublisher } from './publisher.registry';
import { selectAngle } from './angle-selector';
import { generateCreative } from './creative-generator';
import { SocialPublisherError } from './publisher.interface';

const prisma = new PrismaClient();
const MAX_BACKOFF_MS = 30 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 3;

export function stablePostContent(post: { platform: string; contentType: string; title: string | null; caption: string; hashtags: string | null; mediaUrls: string | null; linkUrl: string | null }) {
  return JSON.stringify({
    platform: post.platform,
    contentType: post.contentType,
    title: post.title,
    caption: post.caption,
    hashtags: post.hashtags,
    mediaUrls: post.mediaUrls,
    linkUrl: post.linkUrl,
  });
}

export function hashPostContent(post: Parameters<typeof stablePostContent>[0]) {
  return createHash('sha256').update(stablePostContent(post)).digest('hex');
}

export function retryDelayMs(attempt: number) {
  return Math.min(MAX_BACKOFF_MS, 30_000 * 2 ** Math.max(0, Math.min(10, attempt - 1)));
}

export async function createPostingDraft(input: {
  brandId: string; productId?: string | null; socialAccountId: string; idempotencyKey: string;
  scheduledFor?: Date | null; title?: string | null; caption?: string; hashtags?: string[] | string;
  contentType?: string; mediaUrls?: string[]; linkUrl?: string | null;
}) {
  const existing = await prisma.socialPostJob.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { post: true } });
  if (existing) return { job: existing, reused: true };
  try {
    const job = await prisma.$transaction(async tx => {
      const [brand, account, product] = await Promise.all([
        tx.socialBrand.findUnique({ where: { id: input.brandId } }),
        tx.socialAccount.findUnique({ where: { id: input.socialAccountId } }),
        input.productId ? tx.socialProduct.findUnique({ where: { id: input.productId } }) : Promise.resolve(null),
      ]);
      if (!brand?.active) throw new Error('SOCIAL_BRAND_NOT_FOUND');
      if (!account || account.workspaceId !== brand.workspaceId) throw new Error('SOCIAL_ACCOUNT_BRAND_MISMATCH');
      if (product && product.brandId !== brand.id) throw new Error('SOCIAL_PRODUCT_BRAND_MISMATCH');
      const platform = account.platform;
      if (!getSocialPublisher(platform)) throw new Error('SOCIAL_PLATFORM_UNSUPPORTED');
      if (input.scheduledFor && input.scheduledFor.getTime() <= Date.now()) throw new Error('SCHEDULED_FOR_MUST_BE_FUTURE');
      const post = await tx.socialPost.create({ data: {
        workspaceId: brand.workspaceId,
        platform,
        title: input.title?.trim().slice(0, 200) || null,
        caption: String(input.caption || '').trim().slice(0, 5000),
        hashtags: Array.isArray(input.hashtags) ? input.hashtags.map(String).join(' ') : input.hashtags || null,
        contentType: String(input.contentType || 'TEXT').toUpperCase(),
        mediaUrls: input.mediaUrls?.length ? JSON.stringify(input.mediaUrls) : null,
        linkUrl: input.linkUrl?.trim().slice(0, 2048) || null,
        scheduledFor: input.scheduledFor || null,
        status: 'DRAFT',
      } });
      return tx.socialPostJob.create({ data: {
        brandId: brand.id, productId: product?.id || null, socialAccountId: account.id,
        postId: post.id, idempotencyKey: input.idempotencyKey,
        maxAttempts: DEFAULT_MAX_ATTEMPTS, status: 'DRAFT',
      }, include: { post: true } });
    });
    return { job, reused: false };
  } catch (error: any) {
    if (error?.code === 'P2002') {
      const duplicate = await prisma.socialPostJob.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { post: true } });
      if (duplicate) return { job: duplicate, reused: true };
    }
    throw error;
  }
}

export async function regeneratePostingDraft(jobId: string) {
  const job = await prisma.socialPostJob.findUnique({
    where: { id: jobId },
    include: { brand: true, product: true, post: true, socialAccount: true },
  });
  if (!job) throw new Error('SOCIAL_POST_JOB_NOT_FOUND');
  if (job.status !== 'DRAFT') throw new Error('APPROVED_CONTENT_IMMUTABLE');
  const angle = await selectAngle({ brandId: job.brandId, platform: job.socialAccount.platform, rotationIndex: job.attempts + job.createdAt.getUTCDate() });
  const creative = await generateCreative({ brand: job.brand, product: job.product, platform: job.socialAccount.platform, angle: angle.angle });
  return prisma.$transaction(async tx => {
    const current = await tx.socialPostJob.findUnique({ where: { id: jobId } });
    if (!current || current.status !== 'DRAFT') throw new Error('APPROVED_CONTENT_IMMUTABLE');
    let metadata: Record<string, any> = {};
    try { metadata = JSON.parse(job.post.metadata || '{}'); } catch {}
    let mediaUrls: string[] = [];
    try { const parsed = JSON.parse(job.product?.imageUrls || '[]'); if (Array.isArray(parsed)) mediaUrls = parsed.filter((url: unknown) => typeof url === 'string' && /^https?:\/\//i.test(url)); } catch {}
    const contentType = creative.contentType === 'IMAGE' && mediaUrls.length ? 'IMAGE' : 'TEXT';
    await tx.socialPost.update({ where: { id: job.postId }, data: {
      title: creative.title || null,
      caption: creative.caption,
      hashtags: creative.hashtags.join(' '),
      contentType,
      mediaUrls: mediaUrls.length && contentType === 'IMAGE' ? JSON.stringify([mediaUrls[0]]) : null,
      status: 'DRAFT',
      metadata: JSON.stringify({ ...metadata, aiProvider: creative.provider, aiModel: creative.model, aiFallback: creative.fallback, registeredProductPhoto: Boolean(mediaUrls.length && contentType === 'IMAGE') }),
    } });
    return tx.socialPostJob.update({ where: { id: jobId }, data: { angle: angle.angle, contentHash: null, approvedContent: null } });
  });
}

export async function approvePostingJob(jobId: string, approvedBy: string, options: { tiktokConsent?: boolean } = {}) {
  if (!approvedBy.trim()) throw new Error('APPROVER_REQUIRED');
  return prisma.$transaction(async tx => {
    const job = await tx.socialPostJob.findUnique({ where: { id: jobId }, include: { post: true, socialAccount: true } });
    if (!job) throw new Error('SOCIAL_POST_JOB_NOT_FOUND');
    if (job.status !== 'DRAFT') throw new Error('JOB_NOT_APPROVABLE');
    if (!job.post.caption.trim()) throw new Error('POST_CONTENT_REQUIRED');
    let postMetadata: Record<string, any> = {};
    try { postMetadata = JSON.parse(job.post.metadata || '{}'); } catch {}
    if (job.post.platform === 'TIKTOK' && options.tiktokConsent !== true) throw new Error('TIKTOK_EXPLICIT_CONSENT_REQUIRED');
    if (job.post.platform === 'TIKTOK') postMetadata.tiktokConsentAt = new Date().toISOString();
    const approvedContent = stablePostContent(job.post);
    const contentHash = hashPostContent(job.post);
    const changed = await tx.socialPostJob.updateMany({
      where: { id: job.id, status: 'DRAFT', approvedAt: null },
      data: { status: 'APPROVED', approvedAt: new Date(), approvedBy: approvedBy.slice(0, 160), approvedContent, contentHash },
    });
    if (!changed.count) throw new Error('JOB_NOT_APPROVABLE');
    await tx.socialPost.update({ where: { id: job.postId }, data: { status: 'APPROVED', ...(job.post.platform === 'TIKTOK' ? { metadata: JSON.stringify(postMetadata) } : {}) } });
    await tx.socialPublishLog.create({ data: {
      postId: job.postId, platform: job.post.platform, outcome: 'APPROVED',
      message: `Approved by ${approvedBy.slice(0, 160)}; content hash ${contentHash}`,
    } });
    return tx.socialPostJob.findUnique({ where: { id: job.id }, include: { post: true } });
  });
}

export async function updatePostingDraft(jobId: string, input: { title?: string | null; caption?: string; hashtags?: string[] | string; contentType?: string; mediaUrls?: string[]; linkUrl?: string | null; scheduledFor?: Date | null }) {
  return prisma.$transaction(async tx => {
    const job = await tx.socialPostJob.findUnique({ where: { id: jobId }, include: { post: true } });
    if (!job) throw new Error('SOCIAL_POST_JOB_NOT_FOUND');
    if (job.status !== 'DRAFT') throw new Error('APPROVED_CONTENT_IMMUTABLE');
    const content = {
      title: input.title === undefined ? job.post.title : input.title?.trim().slice(0, 200) || null,
      caption: input.caption === undefined ? job.post.caption : input.caption.trim().slice(0, 5000),
      hashtags: input.hashtags === undefined ? job.post.hashtags : Array.isArray(input.hashtags) ? input.hashtags.map(String).join(' ') : input.hashtags,
      contentType: input.contentType === undefined ? job.post.contentType : input.contentType.toUpperCase(),
      mediaUrls: input.mediaUrls === undefined ? job.post.mediaUrls : input.mediaUrls.length ? JSON.stringify(input.mediaUrls) : null,
      linkUrl: input.linkUrl === undefined ? job.post.linkUrl : input.linkUrl?.trim().slice(0, 2048) || null,
    };
    await tx.socialPost.update({ where: { id: job.postId }, data: { ...content, scheduledFor: input.scheduledFor === undefined ? job.post.scheduledFor : input.scheduledFor } });
    return tx.socialPostJob.update({ where: { id: jobId }, data: { angle: null, contentHash: null } });
  });
}

function errorKind(error: any): 'PERMANENT' | 'TRANSIENT' | 'UNKNOWN_DELIVERY' | 'INTEGRATION_REQUIRED' {
  if (error instanceof SocialPublisherError) return error.kind;
  return 'PERMANENT';
}

export async function processPostingJob(jobId: string) {
  const claimed = await prisma.$transaction(async tx => {
    const job = await tx.socialPostJob.findUnique({ where: { id: jobId }, include: { post: true, socialAccount: true } });
    if (!job || !['APPROVED', 'TRANSIENT'].includes(job.status)) return null;
    if (job.nextAttemptAt && job.nextAttemptAt > new Date()) return null;
    let postMetadata: Record<string, any> = {};
    try { postMetadata = JSON.parse(job.post.metadata || '{}'); } catch {}
    if (job.post.platform === 'TIKTOK' && (typeof postMetadata.tiktokConsentAt !== 'string' || !Number.isFinite(Date.parse(postMetadata.tiktokConsentAt)))) {
      await tx.socialPostJob.update({ where: { id: job.id }, data: { status: 'PERMANENT', lastError: 'Explicit TikTok publication consent is missing; publication blocked.' } });
      await tx.socialPost.update({ where: { id: job.postId }, data: { status: 'PERMANENT', lastError: 'Explicit TikTok publication consent is missing; publication blocked.' } });
      return null;
    }
    if (job.attempts >= job.maxAttempts) {
      await tx.socialPostJob.update({ where: { id: job.id }, data: { status: 'PERMANENT', lastError: 'Automatic retry limit reached.' } });
      await tx.socialPost.update({ where: { id: job.postId }, data: { status: 'PERMANENT', lastError: 'Automatic retry limit reached.' } });
      return null;
    }
    const currentContent = stablePostContent(job.post);
    if (!job.approvedContent || !job.contentHash || job.approvedContent !== currentContent || job.contentHash !== hashPostContent(job.post)) {
      await tx.socialPostJob.update({ where: { id: job.id }, data: { status: 'PERMANENT', lastError: 'Approved content snapshot mismatch; publication blocked.' } });
      await tx.socialPost.update({ where: { id: job.postId }, data: { status: 'PERMANENT', lastError: 'Approved content snapshot mismatch; publication blocked.' } });
      return null;
    }
    const lock = await tx.socialPostJob.updateMany({
      where: { id: job.id, status: job.status, attempts: job.attempts, contentHash: job.contentHash },
      data: { status: 'PROCESSING', attempts: { increment: 1 }, lockedAt: new Date(), nextAttemptAt: null, lastError: null },
    });
    if (!lock.count) return null;
    const postLock = await tx.socialPost.updateMany({ where: { id: job.postId, status: { in: ['APPROVED', 'TRANSIENT'] } }, data: { status: 'PUBLISHING', lastError: null } });
    if (!postLock.count) throw new Error('POST_LOCK_CONFLICT');
    await tx.socialPublishLog.create({ data: { postId: job.postId, platform: job.post.platform, outcome: 'STARTED', message: `Posting attempt ${job.attempts + 1}; account ${job.socialAccountId}.` } });
    return job;
  });
  if (!claimed) return { status: 'NOT_CLAIMED' as const };

  const adapter = getSocialPublisher(claimed.socialAccount.platform);
  let outcome: { status: string; externalPostId?: string; publishedUrl?: string; message: string };
  try {
    if (!adapter) throw new SocialPublisherError('INTEGRATION_REQUIRED', `No adapter registered for ${claimed.socialAccount.platform}.`);
    const result = await adapter.publish({ post: claimed.post, account: claimed.socialAccount });
    outcome = result.status === 'PUBLISHED' && !result.externalPostId
      ? { status: 'UNKNOWN_DELIVERY', message: 'Provider returned no external publication ID; manual reconciliation is required.' }
      : { ...result, status: result.status };
  } catch (error: any) {
    outcome = { status: errorKind(error), message: String(error?.message || 'Provider publication failed.').slice(0, 500) };
  }

  const attemptedCount = claimed.attempts + 1;
  const finalStatus = outcome.status === 'TRANSIENT' && attemptedCount >= claimed.maxAttempts ? 'PERMANENT' : outcome.status;
  const nextAttemptAt = finalStatus === 'TRANSIENT' ? new Date(Date.now() + retryDelayMs(attemptedCount)) : null;
  await prisma.$transaction(async tx => {
    const current = await tx.socialPostJob.findUnique({ where: { id: claimed.id }, select: { status: true, lockedAt: true } });
    if (!current || current.status !== 'PROCESSING') return;
    await tx.socialPostJob.updateMany({
      where: { id: claimed.id, status: 'PROCESSING', lockedAt: current.lockedAt },
      data: {
        status: finalStatus,
        externalPostId: outcome.externalPostId || claimed.externalPostId,
        publishedUrl: outcome.publishedUrl || null,
        lastError: ['PUBLISHED', 'PROCESSING'].includes(finalStatus) ? null : outcome.message,
        nextAttemptAt,
        lockedAt: finalStatus === 'PROCESSING' ? current.lockedAt : null,
      },
    });
    await tx.socialPost.update({ where: { id: claimed.postId }, data: {
      status: finalStatus,
      externalPostId: outcome.externalPostId || claimed.externalPostId,
      publishedUrl: outcome.publishedUrl || null,
      publishedAt: finalStatus === 'PUBLISHED' ? new Date() : null,
      lastError: ['PUBLISHED', 'PROCESSING'].includes(finalStatus) ? null : outcome.message,
    } });
    await tx.socialPublishLog.create({ data: {
      postId: claimed.postId, platform: claimed.post.platform, outcome: finalStatus,
      message: outcome.message.slice(0, 500),
    } });
  });
  return { status: finalStatus };
}

export async function resolveUnknownDelivery(input: { jobId: string; delivered: boolean; evidence: string; externalPostId?: string; publishedUrl?: string }) {
  const evidence = input.evidence.trim().slice(0, 1000);
  if (evidence.length < 8) throw new Error('RECONCILIATION_EVIDENCE_REQUIRED');
  return prisma.$transaction(async tx => {
    const job = await tx.socialPostJob.findUnique({ where: { id: input.jobId }, include: { post: true } });
    if (!job || job.status !== 'UNKNOWN_DELIVERY') throw new Error('JOB_NOT_AWAITING_RECONCILIATION');
    const status = input.delivered ? 'PUBLISHED' : 'TRANSIENT';
    const changed = await tx.socialPostJob.updateMany({ where: { id: job.id, status: 'UNKNOWN_DELIVERY' }, data: {
      status, externalPostId: input.externalPostId || job.externalPostId,
      publishedUrl: input.publishedUrl || null, nextAttemptAt: input.delivered ? null : new Date(),
      lastError: input.delivered ? null : 'Owner verified that the provider did not publish; retry is explicitly authorized.',
    } });
    if (!changed.count) throw new Error('JOB_NOT_AWAITING_RECONCILIATION');
    await tx.socialPost.update({ where: { id: job.postId }, data: {
      status, externalPostId: input.externalPostId || job.externalPostId,
      publishedUrl: input.publishedUrl || null, publishedAt: input.delivered ? new Date() : null,
      lastError: input.delivered ? null : 'Owner verified no delivery; retry is explicitly authorized.',
    } });
    await tx.socialPublishLog.create({ data: { postId: job.postId, platform: job.post.platform, outcome: 'MANUAL_RECONCILIATION', message: `${input.delivered ? 'Delivered' : 'Not delivered'}; evidence: ${evidence}` } });
    return { status };
  });
}

export async function addPostMetric(input: { jobId: string; metric: string; value: number; source: string }) {
  const allowed = new Set(['IMPRESSIONS', 'LIKES', 'COMMENTS', 'SHARES', 'SAVES', 'CLICKS', 'CONVERSIONS']);
  if (!allowed.has(input.metric) || !Number.isFinite(input.value) || input.value < 0 || !input.source.trim()) throw new Error('INVALID_SOCIAL_POST_METRIC');
  return prisma.socialPostMetric.create({ data: { jobId: input.jobId, metric: input.metric, value: input.value, source: input.source.trim().slice(0, 160) } });
}
