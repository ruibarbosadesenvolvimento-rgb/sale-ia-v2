const mockClientGet = jest.fn();

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    mercadoLivreAccount: { findUnique: jest.fn() },
    mercadoLivreItem: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
  },
}));

jest.mock('../src/modules/mercadoLivre/auth/tokenService', () => ({
  tokenService: { getValidToken: jest.fn(async () => 'access-token') },
}));

jest.mock('../src/modules/mercadoLivre/api/mercadoLivreClient', () => ({
  MercadoLivreClient: jest.fn().mockImplementation(() => ({ get: (...args: any[]) => mockClientGet(...args) })),
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { mercadoLivreSyncService } from '../src/modules/mercadoLivre/services/mercadoLivreSyncService';

const db = prisma as any;

describe('Mercado Livre single item sync account ownership', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.mercadoLivreAccount.findUnique.mockResolvedValue({ id: 'account-1', mlUserId: '123456789' });
    db.mercadoLivreItem.findUnique.mockResolvedValue(null);
    db.mercadoLivreItem.create.mockResolvedValue({ id: 'item-db-1' });
    db.mercadoLivreItem.update.mockResolvedValue({ id: 'item-db-1' });
    mockClientGet.mockResolvedValue({
      id: 'MLB123456',
      title: 'Item de teste',
      status: 'active',
      price: 99.9,
      available_quantity: 10,
      permalink: 'https://produto.mercadolivre.com.br/MLB123456',
    });
  });

  it('does not reassign an item already owned by another account', async () => {
    db.mercadoLivreItem.findUnique.mockResolvedValue({
      id: 'item-db-1',
      accountId: 'account-other',
      mlItemId: 'MLB123456',
    });

    await expect(mercadoLivreSyncService.syncSingleItem('account-1', 'MLB123456'))
      .rejects.toThrow('ITEM_ACCOUNT_MISMATCH');
    expect(db.mercadoLivreItem.update).not.toHaveBeenCalled();
    expect(db.mercadoLivreItem.create).not.toHaveBeenCalled();
  });

  it('updates an item only within its existing owner account', async () => {
    db.mercadoLivreItem.findUnique.mockResolvedValue({
      id: 'item-db-1',
      accountId: 'account-1',
      mlItemId: 'MLB123456',
    });

    const result = await mercadoLivreSyncService.syncSingleItem('account-1', 'MLB123456');

    expect(db.mercadoLivreItem.update).toHaveBeenCalledWith({
      where: { mlItemId: 'MLB123456' },
      data: expect.not.objectContaining({ accountId: expect.anything() }),
    });
    expect(result.action).toBe('updated');
  });
});
