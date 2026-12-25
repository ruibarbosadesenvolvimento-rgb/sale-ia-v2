import { PrismaClient } from '@prisma/client';
import { getSocialPublisher } from './publisher.registry';

const prisma = new PrismaClient();
const STALE_PROCESSING_MS = 10 * 60 * 1000;

async function transition(job: any, status: 'PUBLISHED' | 'PERMANENT' | 'UNKNOWN_DELIVERY', message: string): Promise<boolean> {
  return prisma.$transaction(async tx => {
    const changed = await tx.socialPostJob.updateMany({ where: { id: job.id, status: 'PROCESSING', updatedAt: job.updatedAt }, data: {
      status,
      lastError: status === 'PUBLISHED' ? null : message.slice(0, 500),
      publishedUrl: job.publishedUrl || null,
      lockedAt: null,
    } });
    if (!changed.count) return false;
    await tx.socialPost.update({ where: { id: job.postId }, data: {
      status,
      externalPostId: job.externalPostId || null,
      publishedUrl: job.publishedUrl || null,
      publishedAt: status === 'PUBLISHED' ? new Date() : null,
      lastError: status === 'PUBLISHED' ? null : message.slice(0, 500),
    } });
    await tx.socialPublishLog.create({ data: { postId: job.postId, platform: job.post.platform, outcome: status, message: message.slice(0, 500) } });
    return true;
  });
}

export async function reconcilePostingJobs(limit = 50): Promise<{ checked: number; changed: number }> {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit || 50)));
  const cutoff = new Date(Date.now() - STALE_PROCESSING_MS);
  const jobs = await prisma.socialPostJob.findMany({
    where: { status: 'PROCESSING', updatedAt: { lte: cutoff } },
    include: { post: true, socialAccount: true },
    orderBy: { updatedAt: 'asc' },
    take: safeLimit,
  });
  let changed = 0;
  for (const job of jobs) {
    const adapter = getSocialPublisher(job.socialAccount.platform);
    if (!job.externalPostId || !adapter?.reconcile) {
      if (await transition(job, 'UNKNOWN_DELIVERY', 'Delivery could not be verified safely. Manual provider reconciliation is required; automatic re-send is blocked.')) changed++;
      continue;
    }
    try {
      const result = await adapter.reconcile({ post: job.post, account: job.socialAccount });
      if (result === 'PUBLISHED') {
        if (await transition(job, 'PUBLISHED', 'Provider reconciliation confirmed delivery.')) changed++;
      } else if (result === 'PERMANENT') {
        if (await transition(job, 'PERMANENT', 'Provider reconciliation confirmed a permanent publication failure.')) changed++;
      } else {
        await prisma.socialPostJob.updateMany({ where: { id: job.id, status: 'PROCESSING', updatedAt: job.updatedAt }, data: { lockedAt: new Date() } });
      }
    } catch (error: any) {
      await prisma.$transaction(async tx => {
        await tx.socialPostJob.updateMany({ where: { id: job.id, status: 'PROCESSING', updatedAt: job.updatedAt }, data: { lockedAt: new Date() } });
        await tx.socialPublishLog.create({ data: {
          postId: job.postId,
          platform: job.post.platform,
          outcome: 'RECONCILIATION_CHECK_FAILED',
          message: String(error?.message || 'Provider reconciliation failed.').slice(0, 400),
        } });
      });
    }
  }
  return { checked: jobs.length, changed };
}
