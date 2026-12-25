const mockPrisma: any = { socialPostJob: { findMany: jest.fn() } };
jest.mock('@prisma/client', () => ({ PrismaClient: jest.fn(() => mockPrisma) }));

import { getAnglePerformance, recommendAngle } from '../src/modules/social-media-factory/metrics-optimizer';

describe('social posting metrics optimizer', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reports rotation when no observed provider metrics exist', async () => {
    mockPrisma.socialPostJob.findMany.mockResolvedValue([]);
    await expect(recommendAngle('brand-1', 'FACEBOOK', 1)).resolves.toMatchObject({
      angle: 'HOW_TO', basis: 'ROTATION', observations: 0, engagementRate: null,
    });
  });

  it('selects the best observed angle only after at least three measured posts', async () => {
    mockPrisma.socialPostJob.findMany.mockResolvedValue([
      ...Array.from({ length: 3 }, () => ({ angle: 'EDUCATIONAL', metrics: [{ metric: 'IMPRESSIONS', value: 100 }, { metric: 'LIKES', value: 20 }] })),
      ...Array.from({ length: 3 }, () => ({ angle: 'HOW_TO', metrics: [{ metric: 'IMPRESSIONS', value: 100 }, { metric: 'LIKES', value: 5 }] })),
    ]);
    const result = await getAnglePerformance('brand-1', 'FACEBOOK');
    expect(result).toEqual(expect.arrayContaining([
      expect.objectContaining({ angle: 'EDUCATIONAL', samples: 3, rate: 0.2 }),
    ]));
    await expect(recommendAngle('brand-1', 'FACEBOOK')).resolves.toMatchObject({ angle: 'EDUCATIONAL', basis: 'OBSERVED_METRICS', observations: 3 });
  });
});
