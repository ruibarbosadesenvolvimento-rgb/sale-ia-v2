jest.mock('../../lib/prisma', () => ({
  prisma: {
    dropshippingResearchWatch: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
    },
  },
}));

jest.mock('../mercadoLivreResearchAdapter', () => ({
  searchMercadoLivreCatalog: jest.fn(),
}));

jest.mock('../dropshippingTrendsService', () => ({
  collectMercadoLivreTrendsIfDue: jest.fn().mockResolvedValue(false),
}));

import { prisma } from '../../lib/prisma';
import { searchMercadoLivreCatalog } from '../mercadoLivreResearchAdapter';
import { runDueDropshippingResearchWatches } from '../dropshippingResearchScheduler';

const watchDb = prisma.dropshippingResearchWatch as unknown as {
  findMany: jest.Mock;
  findUnique: jest.Mock;
  updateMany: jest.Mock;
  update: jest.Mock;
};

describe('Dropshipping research scheduler concurrency guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.DROPSHIPPING_TREND_CATEGORY_IDS;
    watchDb.findMany.mockResolvedValue([{ query: 'organizador de cabos' }]);
    watchDb.findUnique.mockResolvedValue({
      id: 'watch-1',
      query: 'organizador de cabos',
      enabled: true,
      intervalMinutes: 60,
    });
    watchDb.updateMany.mockResolvedValue({ count: 0 });
  });

  test('does not collect a watch when another scheduler instance already claimed it', async () => {
    await runDueDropshippingResearchWatches();

    expect(watchDb.updateMany).toHaveBeenCalledTimes(1);
    const claim = watchDb.updateMany.mock.calls[0][0];
    expect(claim.where.id).toBe('watch-1');
    expect(claim.where.enabled).toBe(true);
    expect(claim.where.AND).toHaveLength(2);
    expect(claim.data.lastStatus).toBe('RUNNING');
    expect(searchMercadoLivreCatalog).not.toHaveBeenCalled();
    expect(watchDb.update).not.toHaveBeenCalled();
  });

  test('does not overlap two scheduler ticks in the same process', async () => {
    let release: (() => void) | undefined;
    watchDb.findMany.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve([]);
    }));

    const first = runDueDropshippingResearchWatches();
    await Promise.resolve();
    const second = runDueDropshippingResearchWatches();

    expect(watchDb.findMany).toHaveBeenCalledTimes(1);
    release?.();
    await Promise.all([first, second]);
  });
});
