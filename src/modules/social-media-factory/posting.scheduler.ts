import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import cron from 'node-cron';
import { PrismaClient } from '@prisma/client';
import { reconcilePostingJobs } from './reconciler';

export const SOCIAL_POSTING_QUEUE = 'social-posting';
const prisma = new PrismaClient();
let connection: IORedis | null = null;
let queue: Queue | null = null;
let started = false;
let schedulerTask: ReturnType<typeof cron.schedule> | null = null;

const flag = (name: string) => String(process.env[name] || '').toLowerCase() === 'true';

function getQueue() {
  if (!connection) connection = new IORedis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', { maxRetriesPerRequest: null, enableOfflineQueue: false });
  if (!queue) queue = new Queue(SOCIAL_POSTING_QUEUE, { connection });
  return queue;
}

export async function enqueueEligiblePostingJobs(limit = 100) {
  if (!flag('SOCIAL_POSTING_ENGINE_ENABLED') || !flag('SOCIAL_POSTING_SCHEDULER_ENABLED')) return 0;
  const now = new Date();
  const jobs = await prisma.socialPostJob.findMany({
    where: {
      status: { in: ['APPROVED', 'TRANSIENT'] },
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      post: { is: { OR: [{ scheduledFor: null }, { scheduledFor: { lte: now } }] } },
    },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
    take: Math.min(500, Math.max(1, limit)),
  });
  for (const job of jobs) {
    await getQueue().add('publish', { jobId: job.id }, {
      jobId: `social-post-${job.id}`,
      attempts: 1,
      removeOnComplete: true,
      removeOnFail: 100,
    });
  }
  return jobs.length;
}

export function startPostingScheduler() {
  if (started || !flag('SOCIAL_POSTING_ENGINE_ENABLED') || !flag('SOCIAL_POSTING_SCHEDULER_ENABLED')) return false;
  started = true;
  schedulerTask = cron.schedule('* * * * *', async () => {
    try {
      await enqueueEligiblePostingJobs();
      await reconcilePostingJobs();
    } catch (error: any) {
      console.error('[SOCIAL POSTING] scheduler failed:', String(error?.message || error).slice(0, 400));
    }
  }, { timezone: process.env.SOCIAL_MEDIA_FACTORY_TIMEZONE || 'America/Sao_Paulo' });
  return true;
}

export function stopPostingScheduler() {
  schedulerTask?.stop();
  schedulerTask = null;
  started = false;
}

export async function closePostingQueue() {
  if (queue) await queue.close();
  queue = null;
  if (connection) await connection.quit();
  connection = null;
}
