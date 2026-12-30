import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import cron from 'node-cron';
import { PrismaClient } from '@prisma/client';
import { reconcilePostingJobs } from './reconciler';
import { createPostingDraft, regeneratePostingDraft } from './posting.service';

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

export function wallClockParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const map = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const weekday = ({ Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 } as Record<string, number>)[map.weekday] || 1;
  return { date: `${map.year}-${map.month}-${map.day}`, time: `${map.hour}:${map.minute}`, weekday };
}

export function localWallTimeToDate(date: string, time: string, timezone: string) {
  const target = Date.parse(`${date}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(target));
  const map = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const represented = Date.parse(`${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}:${map.second}Z`);
  return new Date(target - (represented - target));
}

export async function generateScheduledBrandDrafts(now = new Date()) {
  if (!flag('SOCIAL_POSTING_ENGINE_ENABLED') || !flag('SOCIAL_POSTING_SCHEDULER_ENABLED')) return 0;
  const brands = await prisma.socialBrand.findMany({
    where: { active: true },
    include: {
      products: { where: { active: true }, orderBy: { name: 'asc' } },
      workspace: { include: { accounts: {
        where: { status: { in: ['AUTHORIZED', 'CONNECTED', 'AVAILABLE'] }, accessTokenEncrypted: { not: null } },
        orderBy: { createdAt: 'asc' },
      } } },
    },
  });
  let created = 0;
  for (const brand of brands) {
    let settings: any;
    try { settings = JSON.parse(brand.publicationSettings || '{}'); } catch { continue; }
    if (settings.enabled !== true) continue;
    const timezone = brand.timezone || brand.workspace.timezone || 'America/Sao_Paulo';
    let wall: ReturnType<typeof wallClockParts>;
    try { wall = wallClockParts(now, timezone); } catch { continue; }
    const times = Array.isArray(settings.times) ? [...new Set(settings.times.filter((value: unknown) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value))))] : [];
    const weekdays = Array.isArray(settings.weekdays) ? settings.weekdays : [1, 2, 3, 4, 5, 6, 7];
    const timeIndex = times.indexOf(wall.time);
    if (timeIndex < 0 || !weekdays.includes(wall.weekday) || Number(settings.postsPerDay ?? times.length) <= timeIndex) continue;
    const configuredPlatforms = Array.isArray(settings.platforms) ? settings.platforms.map((value: unknown) => String(value).toUpperCase()) : [];
    const eligibleAccounts = brand.workspace.accounts.filter(account => !configuredPlatforms.length || configuredPlatforms.includes(account.platform));
    // The UI configures networks, not individual duplicate accounts. Use one
    // deterministic authorized account per platform and create a draft for
    // every selected platform at every configured daily time slot.
    const accountsByPlatform = new Map<string, typeof eligibleAccounts[number]>();
    for (const account of eligibleAccounts) {
      if (!accountsByPlatform.has(account.platform)) accountsByPlatform.set(account.platform, account);
    }
    const accounts = [...accountsByPlatform.values()];
    if (!accounts.length) continue;
    const product = brand.products.length ? brand.products[timeIndex % brand.products.length] : null;
    const scheduledFor = new Date(now.getTime() + 60_000);
    for (const account of accounts) {
      const key = `brand-schedule:${brand.id}:${wall.date}:${wall.time}:${account.id}`;
      try {
        const result = await createPostingDraft({ brandId: brand.id, productId: product?.id, socialAccountId: account.id, idempotencyKey: key, scheduledFor });
        if (!result.job.post.caption && result.job.status === 'DRAFT') {
          await regeneratePostingDraft(result.job.id);
          created++;
        }
      } catch (error: any) {
        console.warn('[SOCIAL POSTING] scheduled draft generation failed:', String(error?.message || 'AI generation failed').slice(0, 180));
      }
    }
  }
  return created;
}

export function startPostingScheduler() {
  if (started || !flag('SOCIAL_POSTING_ENGINE_ENABLED') || !flag('SOCIAL_POSTING_SCHEDULER_ENABLED')) return false;
  started = true;
  schedulerTask = cron.schedule('* * * * *', async () => {
    try {
      await generateScheduledBrandDrafts();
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
