const mockPrisma: any = {
  mercadoLivreAccount: { findUnique: jest.fn() },
  mercadoLivreOrder: { findUnique: jest.fn(), update: jest.fn(), create: jest.fn() },
};
const mockGetValidToken = jest.fn();
const mockClientGet = jest.fn();

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({ prisma: mockPrisma }));
jest.mock('../src/modules/mercadoLivre/auth/tokenService', () => ({
  tokenService: { getValidToken: (...args: any[]) => mockGetValidToken(...args) },
}));
jest.mock('../src/modules/mercadoLivre/api/mercadoLivreClient', () => ({
  MercadoLivreClient: jest.fn().mockImplementation(() => ({ get: (...args: any[]) => mockClientGet(...args) })),
}));

import { MercadoLivreOrderSyncService } from '../src/modules/mercadoLivre/services/mercadoLivreOrderSyncService';

describe('Mercado Livre order account isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.mercadoLivreAccount.findUnique.mockResolvedValue({ id: 'account-a', mlUserId: 'seller-a' });
    mockGetValidToken.mockResolvedValue('access-token-test');
    mockClientGet.mockResolvedValue({ results: [{ id: 12345, status: 'paid', total_amount: 100, date_created: '2026-12-01T00:00:00.000Z' }] });
  });

  it('does not reassign or update an existing order owned by another account', async () => {
    mockPrisma.mercadoLivreOrder.findUnique.mockResolvedValue({ id: 'db-order-1', accountId: 'account-b' });

    const result = await new MercadoLivreOrderSyncService().syncOrders('account-a');

    expect(result.success).toBe(false);
    expect(result.failed).toBe(1);
    expect(result.errors).toEqual(expect.arrayContaining([expect.stringContaining('ORDER_ACCOUNT_MISMATCH')]));
    expect(mockPrisma.mercadoLivreOrder.update).not.toHaveBeenCalled();
    expect(mockPrisma.mercadoLivreOrder.create).not.toHaveBeenCalled();
  });

  it('updates only mutable order fields for the owning account', async () => {
    mockPrisma.mercadoLivreOrder.findUnique.mockResolvedValue({ id: 'db-order-1', accountId: 'account-a' });
    mockPrisma.mercadoLivreOrder.update.mockResolvedValue({ id: 'db-order-1' });

    const result = await new MercadoLivreOrderSyncService().syncOrders('account-a');

    expect(result.success).toBe(true);
    expect(result.updated).toBe(1);
    expect(mockPrisma.mercadoLivreOrder.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { mlOrderId: '12345' },
      data: expect.not.objectContaining({ accountId: expect.anything() }),
    }));
  });
});
