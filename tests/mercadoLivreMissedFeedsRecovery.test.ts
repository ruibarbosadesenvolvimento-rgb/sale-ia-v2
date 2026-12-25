const mockClientGet = jest.fn();

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    mercadoLivreAccount: { findUnique: jest.fn() },
    mercadoLivreWebhookEvent: { findFirst: jest.fn(), create: jest.fn() },
  },
}));

jest.mock('../src/modules/mercadoLivre/auth/tokenService', () => ({
  tokenService: { getValidToken: jest.fn(async () => 'access-token') },
}));

jest.mock('../src/modules/mercadoLivre/api/mercadoLivreClient', () => ({
  MercadoLivreClient: jest.fn().mockImplementation(() => ({ get: (...args: any[]) => mockClientGet(...args) })),
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { mercadoLivreMissedFeedsRecoveryService } from '../src/modules/mercadoLivre/services/missedFeedsRecoveryService';

const db = prisma as any;

describe('Mercado Livre missed_feeds recovery', () => {
  const previousAppId = process.env.MERCADO_LIVRE_APP_ID;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.MERCADO_LIVRE_APP_ID = '123456789';
    db.mercadoLivreAccount.findUnique.mockResolvedValue({
      id: 'account-1',
      mlUserId: '555123456',
      isActive: true,
    });
    db.mercadoLivreWebhookEvent.findFirst.mockResolvedValue(null);
    db.mercadoLivreWebhookEvent.create.mockResolvedValue({ id: 'event-db-1' });
    mockClientGet.mockResolvedValue({ messages: [] });
  });

  afterAll(() => {
    if (previousAppId === undefined) delete process.env.MERCADO_LIVRE_APP_ID;
    else process.env.MERCADO_LIVRE_APP_ID = previousAppId;
  });

  it('fetches lost orders and enqueues only messages for the selected account/app', async () => {
    mockClientGet.mockResolvedValue({
      messages: [
        {
          _id: 'missed-1',
          topic: 'orders_v2',
          resource: '/orders/987654321',
          user_id: '555123456',
          application_id: '123456789',
          sent: '2026-12-25T10:00:00.000Z',
          attempts: 8,
        },
        {
          _id: 'missed-other-user',
          topic: 'orders_v2',
          resource: '/orders/987654322',
          user_id: '999999999',
          application_id: '123456789',
        },
        {
          _id: 'missed-other-app',
          topic: 'orders_v2',
          resource: '/orders/987654323',
          user_id: '555123456',
          application_id: '999999999',
        },
      ],
    });

    const result = await mercadoLivreMissedFeedsRecoveryService.recover({
      accountId: 'account-1',
      topic: 'orders_v2',
      offset: 0,
      limit: 10,
    });

    expect(mockClientGet).toHaveBeenCalledWith('/missed_feeds', {
      app_id: '123456789',
      topic: 'orders_v2',
      offset: 0,
      limit: 10,
    });
    expect(result).toEqual(expect.objectContaining({
      received: 3,
      inserted: 1,
      duplicates: 0,
      ignored: 2,
    }));
    expect(db.mercadoLivreWebhookEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        topic: 'orders_v2',
        resourceId: 'https://api.mercadolibre.com/orders/987654321',
        processed: false,
        payload: expect.stringContaining('"missed_feed_id":"missed-1"'),
      }),
    });
  });

  it('requires site_id for items and passes it to missed_feeds', async () => {
    await expect(mercadoLivreMissedFeedsRecoveryService.recover({
      accountId: 'account-1',
      topic: 'items',
    } as any)).rejects.toThrow('MISSED_FEED_SITE_ID_REQUIRED');

    mockClientGet.mockResolvedValue({ messages: [] });
    await mercadoLivreMissedFeedsRecoveryService.recover({
      accountId: 'account-1',
      topic: 'items',
      siteId: 'MLB',
    });

    expect(mockClientGet).toHaveBeenCalledWith('/missed_feeds', expect.objectContaining({
      topic: 'items',
      site_id: 'MLB',
    }));
  });

  it('deduplicates an already recovered missed feed message', async () => {
    db.mercadoLivreWebhookEvent.findFirst.mockResolvedValue({ id: 'existing-event' });
    mockClientGet.mockResolvedValue({
      messages: [{
        _id: 'missed-duplicate',
        topic: 'shipments',
        resource: '/shipments/123456789',
        user_id: '555123456',
        application_id: '123456789',
      }],
    });

    const result = await mercadoLivreMissedFeedsRecoveryService.recover({
      accountId: 'account-1',
      topic: 'shipments',
    });

    expect(result.duplicates).toBe(1);
    expect(result.inserted).toBe(0);
    expect(db.mercadoLivreWebhookEvent.create).not.toHaveBeenCalled();
  });

  it('rejects recovery without configured application id or active account', async () => {
    delete process.env.MERCADO_LIVRE_APP_ID;
    await expect(mercadoLivreMissedFeedsRecoveryService.recover({
      accountId: 'account-1',
      topic: 'orders_v2',
    })).rejects.toThrow('MERCADO_LIVRE_APP_ID_REQUIRED');

    process.env.MERCADO_LIVRE_APP_ID = '123456789';
    db.mercadoLivreAccount.findUnique.mockResolvedValue({ id: 'account-1', mlUserId: '555123456', isActive: false });
    await expect(mercadoLivreMissedFeedsRecoveryService.recover({
      accountId: 'account-1',
      topic: 'orders_v2',
    })).rejects.toThrow('ACCOUNT_NOT_ACTIVE');
  });
});
