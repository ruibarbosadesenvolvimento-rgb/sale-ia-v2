const mockPrisma = {
  dropshippingResearchWatch: {
    findMany: jest.fn(),
    updateMany: jest.fn(),
  },
};

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({ prisma: mockPrisma }));
jest.mock('../src/modules/mercadoLivre/services/mercadoLivreResearchAdapter', () => ({
  searchMercadoLivreCatalog: jest.fn(),
}));
jest.mock('../src/modules/mercadoLivre/services/dropshippingTrendsService', () => ({
  collectMercadoLivreTrendsIfDue: jest.fn().mockResolvedValue(false),
}));

import { runDueDropshippingResearchWatches } from '../src/modules/mercadoLivre/services/dropshippingResearchScheduler';
import { searchMercadoLivreCatalog } from '../src/modules/mercadoLivre/services/mercadoLivreResearchAdapter';

describe('dropshipping research scheduler atomic claims', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.dropshippingResearchWatch.findMany.mockResolvedValue([{
      id: 'watch-1',
      query: 'organizador',
      nextRunAt: null,
      intervalMinutes: 30,
    }]);
  });

  it('does not collect a watch when another worker already claimed its schedule slot', async () => {
    mockPrisma.dropshippingResearchWatch.updateMany.mockResolvedValue({ count: 0 });

    await runDueDropshippingResearchWatches();

    expect(mockPrisma.dropshippingResearchWatch.updateMany).toHaveBeenCalledWith({
      where: { id: 'watch-1', enabled: true, nextRunAt: null },
      data: expect.objectContaining({ lastStatus: 'RUNNING' }),
    });
    expect(searchMercadoLivreCatalog).not.toHaveBeenCalled();
  });
});
