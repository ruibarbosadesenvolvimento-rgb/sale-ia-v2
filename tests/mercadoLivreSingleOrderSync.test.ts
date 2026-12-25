const mockClientGet = jest.fn();

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    mercadoLivreAccount: { findUnique: jest.fn() },
    mercadoLivreOrder: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
  },
}));

jest.mock('../src/modules/mercadoLivre/auth/tokenService', () => ({
  tokenService: { getValidToken: jest.fn(async () => 'access-token') },
}));

jest.mock('../src/modules/mercadoLivre/api/mercadoLivreClient', () => ({
  MercadoLivreClient: jest.fn().mockImplementation(() => ({ get: (...args: any[]) => mockClientGet(...args) })),
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { mercadoLivreOrderSyncService } from '../src/modules/mercadoLivre/services/mercadoLivreOrderSyncService';

const db = prisma as any;

describe('Mercado Livre single order sync', () => {
  const account = { id: 'account-1', mlUserId: '123456789' };
  const order = {
    id: 987654321,
    seller: { id: 123456789 },
    status: 'paid',
    total_amount: 149.9,
    date_created: '2026-12-25T10:00:00.000Z',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    db.mercadoLivreAccount.findUnique.mockResolvedValue(account);
    db.mercadoLivreOrder.findUnique.mockResolvedValue(null);
    db.mercadoLivreOrder.create.mockResolvedValue({ id: 'order-db-1' });
    db.mercadoLivreOrder.update.mockResolvedValue({ id: 'order-db-1' });
    mockClientGet.mockResolvedValue(order);
  });

  it('fetches the official order resource and creates an account-scoped record', async () => {
    const result = await mercadoLivreOrderSyncService.syncSingleOrder('account-1', '987654321');

    expect(mockClientGet).toHaveBeenCalledWith('/orders/987654321');
    expect(db.mercadoLivreOrder.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        accountId: 'account-1',
        mlOrderId: '987654321',
        status: 'paid',
        totalAmount: 149.9,
      }),
    });
    expect(result).toEqual({ action: 'created' });
  });

  it('updates only the existing order owned by the same account', async () => {
    db.mercadoLivreOrder.findUnique.mockResolvedValue({
      id: 'order-db-1',
      accountId: 'account-1',
      mlOrderId: '987654321',
    });

    const result = await mercadoLivreOrderSyncService.syncSingleOrder('account-1', '987654321');

    expect(db.mercadoLivreOrder.update).toHaveBeenCalledWith({
      where: { mlOrderId: '987654321' },
      data: expect.objectContaining({ status: 'paid', totalAmount: 149.9 }),
    });
    expect(result).toEqual({ action: 'updated' });
  });

  it('rejects an order whose seller does not match the authorized account', async () => {
    mockClientGet.mockResolvedValue({ ...order, seller: { id: 999999999 } });

    await expect(mercadoLivreOrderSyncService.syncSingleOrder('account-1', '987654321'))
      .rejects.toThrow('ORDER_SELLER_MISMATCH');
    expect(db.mercadoLivreOrder.create).not.toHaveBeenCalled();
    expect(db.mercadoLivreOrder.update).not.toHaveBeenCalled();
  });

  it('rejects an existing order associated with another account', async () => {
    db.mercadoLivreOrder.findUnique.mockResolvedValue({
      id: 'order-db-1',
      accountId: 'account-other',
      mlOrderId: '987654321',
    });

    await expect(mercadoLivreOrderSyncService.syncSingleOrder('account-1', '987654321'))
      .rejects.toThrow('ORDER_ACCOUNT_MISMATCH');
    expect(db.mercadoLivreOrder.update).not.toHaveBeenCalled();
  });

  it('rejects malformed order IDs before making API requests', async () => {
    await expect(mercadoLivreOrderSyncService.syncSingleOrder('account-1', 'https://attacker.example/'))
      .rejects.toThrow('INVALID_ORDER_ID');
    expect(mockClientGet).not.toHaveBeenCalled();
  });
});
