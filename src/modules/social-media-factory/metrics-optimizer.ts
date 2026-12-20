import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const ENGAGEMENT_METRICS = new Set(['LIKES', 'COMMENTS', 'SHARES', 'SAVES', 'CLICKS']);

export type AnglePerformance = { angle: string; samples: number; impressions: number; engagements: number; rate: number };

export async function getAnglePerformance(brandId: string, platform: string): Promise<AnglePerformance[]> {
  const jobs = await prisma.socialPostJob.findMany({
    where: { brandId, status: 'PUBLISHED', angle: { not: null }, socialAccount: { platform } },
    select: { angle: true, metrics: { select: { metric: true, value: true } } },
    take: 500,
    orderBy: { createdAt: 'desc' },
  });
  const aggregates = new Map<string, { samples: number; impressions: number; engagements: number }>();
  for (const job of jobs) {
    if (!job.angle) continue;
    const current = aggregates.get(job.angle) || { samples: 0, impressions: 0, engagements: 0 };
    const impressions = job.metrics.filter(item => item.metric === 'IMPRESSIONS').reduce((sum, item) => sum + item.value, 0);
    const engagements = job.metrics.filter(item => ENGAGEMENT_METRICS.has(item.metric)).reduce((sum, item) => sum + item.value, 0);
    if (impressions <= 0) continue;
    current.samples++;
    current.impressions += impressions;
    current.engagements += engagements;
    aggregates.set(job.angle, current);
  }
  return [...aggregates.entries()].map(([angle, value]) => ({
    angle,
    samples: value.samples,
    impressions: value.impressions,
    engagements: value.engagements,
    rate: value.engagements / value.impressions,
  }));
}

export async function recommendAngle(brandId: string, platform: string, rotationIndex = 0) {
  const performance = await getAnglePerformance(brandId, platform);
  const sufficientlyObserved = performance.filter(item => item.samples >= 3);
  if (sufficientlyObserved.length) {
    const best = sufficientlyObserved.sort((a, b) => b.rate - a.rate || b.samples - a.samples)[0];
    return { angle: best.angle, basis: 'OBSERVED_METRICS' as const, observations: best.samples, engagementRate: best.rate };
  }
  const angles = ['EDUCATIONAL', 'HOW_TO', 'BRAND_STORY', 'PRODUCT_OVERVIEW', 'COMMUNITY'];
  const index = Math.abs(Math.floor(rotationIndex)) % angles.length;
  return { angle: angles[index], basis: 'ROTATION' as const, observations: 0, engagementRate: null };
}
