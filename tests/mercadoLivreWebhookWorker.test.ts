jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    mercadoLivreWebhookEvent: {
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    },
    mercadoLivreAccount: {
      findFirst: jest.fn(),
    },
  },
}));

jest.mock('../src/modules/mercadoLivre/services/mercadoLivreSyncService', () => ({
  mercadoLivreSyncService: {
    syncSingleItem: jest.fn(),
  },
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { mercadoLivreSyncService } from '../src/modules/mercadoLivre/services/mercadoLivreSyncService';
import { mercadoLivreWebhookWorker } from '../src/modules/mercadoLivre/workers/mercadoLivreWebhookWorker';

const db = prisma as any;

describe('Mercado Livre webhook worker account isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.mercadoLivreWebhookEvent.findMany.mockResolvedValue([]);
    db.mercadoLivreWebhookEvent.count.mockResolvedValue(0);
    db.mercadoLivreWebhookEvent.update.mockResolvedValue({});
  });

  it('never falls back to another active account when event payload has no user_id', async () => {
    db.mercadoLivreWebhookEvent.findMany.mockResolvedValue([{
      id: 'event-no-user',
      topic: 'items',
      resourceId: 'https://api.mercadolibre.com/items/MLB123456',
      payload: JSON.stringify({ topic: 'items' }),
    }]);

    await mercadoLivreWebhookWorker.runOnce();

    expect(db.mercadoLivreAccount.findFirst).not.toHaveBeenCalled();
    expect(mercadoLivreSyncService.syncSingleItem).not.toHaveBeenCalled();
    expect(db.mercadoLivreWebhookEvent.update).not.toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ processed: true }),
    }));
  });

  it('resolves only the account identified by the notification user_id', async () => {
    db.mercadoLivreWebhookEvent.findMany.mockResolvedValue([{
      id: 'event-user',
      topic: 'items',
      resourceId: 'https://api.mercadolibre.com/items/MLB123456',
      payload: JSON.stringify({ topic: 'items', user_id: '123456789' }),
    }]);
    db.mercadoLivreAccount.findFirst.mockResolvedValue({ id: 'account-123' });
    (mercadoLivreSyncService.syncSingleItem as jest.Mock).mockResolvedValue({ action: 'updated' });

    await mercadoLivreWebhookWorker.runOnce();

    expect(db.mercadoLivreAccount.findFirst).toHaveBeenCalledWith({
      where: { mlUserId: '123456789', isActive: true },
    });
    expect(mercadoLivreSyncService.syncSingleItem).toHaveBeenCalledWith('account-123', 'MLB123456');
  });
});
