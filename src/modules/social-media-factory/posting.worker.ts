import 'dotenv/config';
import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import { closePostingQueue, SOCIAL_POSTING_QUEUE, startPostingScheduler, stopPostingScheduler } from './posting.scheduler';
import { processPostingJob } from './posting.service';

const enabled = (name: string) => String(process.env[name] || '').toLowerCase() === 'true';

export function startSocialPostingWorker() {
  if (!enabled('SOCIAL_POSTING_ENGINE_ENABLED') || !enabled('SOCIAL_POSTING_WORKER_ENABLED')) {
    console.log('[SOCIAL POSTING] worker disabled; both feature flags must be true.');
    return null;
  }
  const connection = new IORedis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', { maxRetriesPerRequest: null, enableOfflineQueue: false });
  const concurrency = Math.min(10, Math.max(1, Number(process.env.SOCIAL_POSTING_WORKER_CONCURRENCY) || 2));
  const worker = new Worker(SOCIAL_POSTING_QUEUE, async queueJob => {
    const jobId = String(queueJob.data?.jobId || '');
    if (!jobId) return { status: 'INVALID_JOB' };
    return processPostingJob(jobId);
  }, { connection, concurrency });
  worker.on('error', error => console.error('[SOCIAL POSTING] worker error:', String(error?.message || error).slice(0, 400)));
  startPostingScheduler();
  const shutdown = async () => {
    stopPostingScheduler();
    await worker.close();
    await connection.quit();
    await closePostingQueue();
  };
  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });
  console.log(`[SOCIAL POSTING] independent worker online; concurrency=${concurrency}.`);
  return worker;
}

if (require.main === module) startSocialPostingWorker();
