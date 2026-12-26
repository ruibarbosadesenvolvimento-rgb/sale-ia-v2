const mockAccountFindFirst = jest.fn();
const mockTrendRunFindMany = jest.fn();

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    mercadoLivreAccount: { findFirst: (...args: any[]) => mockAccountFindFirst(...args) },
    dropshippingTrendRun: { findMany: (...args: any[]) => mockTrendRunFindMany(...args) },
  },
}));

import { compareLatestMercadoLivreTrendRuns } from '../src/modules/mercadoLivre/services/dropshippingTrendsService';

describe('Dropshipping trend site isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('compares only the connected account site instead of hardcoding MLB', async () => {
    mockAccountFindFirst.mockResolvedValue({ siteId: 'MLA' });
    mockTrendRunFindMany.mockResolvedValue([
      {
        id: 'current',
        collectedAt: new Date('2026-12-20T00:00:00.000Z'),
        snapshots: [{ keyword: 'termo', position: 1, trendGroup: 'FASTEST_GROWING' }],
      },
      {
        id: 'previous',
        collectedAt: new Date('2026-12-13T00:00:00.000Z'),
        snapshots: [{ keyword: 'termo', position: 4, trendGroup: 'POPULAR' }],
      },
    ]);

    const result = await compareLatestMercadoLivreTrendRuns();

    expect(mockTrendRunFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { siteId: 'MLA', categoryId: null, status: 'COMPLETED' },
    }));
    expect(result).toMatchObject({
      available: true,
      currentRunId: 'current',
      previousRunId: 'previous',
      changes: [expect.objectContaining({ keyword: 'termo', movement: 'IMPROVED', positionDelta: 3 })],
    });
  });

  it('does not compare stale history when there is no active account', async () => {
    mockAccountFindFirst.mockResolvedValue(null);

    const result = await compareLatestMercadoLivreTrendRuns();

    expect(result).toMatchObject({
      available: false,
      currentRunId: null,
      previousRunId: null,
      changes: [],
    });
    expect(mockTrendRunFindMany).not.toHaveBeenCalled();
  });
});
