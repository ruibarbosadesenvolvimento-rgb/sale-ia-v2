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

jest.mock('../src/modules/mercadoLivre/services/mercadoLivreOrderSyncService', () => ({
  mercadoLivreOrderSyncService: {
    syncSingleOrder: jest.fn(),
  },
}));

jest.mock('../src/modules/mercadoLivre/services/shipmentService', () => ({
  shipmentService: {
    getShipment: jest.fn(),
  },
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { mercadoLivreSyncService } from '../src/modules/mercadoLivre/services/mercadoLivreSyncService';
import { mercadoLivreOrderSyncService } from '../src/modules/mercadoLivre/services/mercadoLivreOrderSyncService';
import { shipmentService } from '../src/modules/mercadoLivre/services/shipmentService';
import { mercadoLivreWebhookWorker } from '../src/modules/mercadoLivre/workers/mercadoLivreWebhookWorker';

const db = prisma as any;

describe('Mercado Livre webhook worker account isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.mercadoLivreWebhookEvent.findMany.mockResolvedValue([]);
    db.mercadoLivreWebhookEvent.count.mockResolvedValue(0);
    db.mercadoLivreWebhookEvent.update.mockResolvedValue({});
    db.mercadoLivreAccount.findFirst.mockResolvedValue({ id: 'account-123' });
    (mercadoLivreOrderSyncService.syncSingleOrder as jest.Mock).mockResolvedValue({ action: 'created' });
    (shipmentService.getShipment as jest.Mock).mockResolvedValue({ id: 'shipment-123' });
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

  it('processes official orders_v2 resources for the account in the notification', async () => {
    db.mercadoLivreWebhookEvent.findMany.mockResolvedValue([{
      id: 'event-order',
      topic: 'orders_v2',
      resourceId: 'https://api.mercadolibre.com/orders/987654321',
      payload: JSON.stringify({ topic: 'orders_v2', user_id: '123456789' }),
    }]);

    await mercadoLivreWebhookWorker.runOnce();

    expect(db.mercadoLivreWebhookEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        topic: { in: expect.arrayContaining(['items', 'orders_v2', 'shipments']) },
      }),
    }));
    expect(mercadoLivreOrderSyncService.syncSingleOrder).toHaveBeenCalledWith('account-123', '987654321');
    expect(db.mercadoLivreWebhookEvent.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'event-order' },
      data: expect.objectContaining({ processed: true }),
    }));
  });

  it('processes official shipments resources with the account-specific token service', async () => {
    db.mercadoLivreWebhookEvent.findMany.mockResolvedValue([{
      id: 'event-shipment',
      topic: 'shipments',
      resourceId: 'https://api.mercadolibre.com/shipments/123456789',
      payload: JSON.stringify({ topic: 'shipments', user_id: '123456789' }),
    }]);

    await mercadoLivreWebhookWorker.runOnce();

    expect(shipmentService.getShipment).toHaveBeenCalledWith('account-123', '123456789');
    expect(db.mercadoLivreWebhookEvent.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'event-shipment' },
      data: expect.objectContaining({ processed: true }),
    }));
  });

  it('keeps malformed resource paths from reaching the Mercado Livre API', async () => {
    db.mercadoLivreWebhookEvent.findMany.mockResolvedValue([{
      id: 'event-invalid-resource',
      topic: 'orders_v2',
      resourceId: 'https://api.mercadolibre.com/items/987654321',
      payload: JSON.stringify({ topic: 'orders_v2', user_id: '123456789' }),
    }]);

    await mercadoLivreWebhookWorker.runOnce();

    expect(mercadoLivreOrderSyncService.syncSingleOrder).not.toHaveBeenCalled();
    expect(db.mercadoLivreWebhookEvent.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'event-invalid-resource' },
      data: expect.objectContaining({ processed: true }),
    }));
  });

});