const mockGetShipment = jest.fn();

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    mercadoLivreAccount: { findUnique: jest.fn() },
    mercadoLivreShipment: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
  },
}));

jest.mock('../src/modules/mercadoLivre/auth/tokenService', () => ({
  tokenService: { getValidToken: jest.fn(async () => 'access-token') },
}));

jest.mock('../src/modules/mercadoLivre/api/mercadoLivreClient', () => ({
  MercadoLivreClient: jest.fn().mockImplementation(() => ({
    getShipment: (...args: any[]) => mockGetShipment(...args),
  })),
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { shipmentService } from '../src/modules/mercadoLivre/services/shipmentService';

const db = prisma as any;

describe('Mercado Livre shipment account isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.mercadoLivreAccount.findUnique.mockResolvedValue({ id: 'account-1', mlUserId: '123456789' });
    db.mercadoLivreShipment.findUnique.mockResolvedValue(null);
    db.mercadoLivreShipment.create.mockResolvedValue({ id: 'shipment-db-1' });
    db.mercadoLivreShipment.update.mockResolvedValue({ id: 'shipment-db-1' });
    mockGetShipment.mockResolvedValue({
      id: '987654321',
      status: 'ready_to_ship',
      tracking_number: 'TRACK123',
      labels: [],
    });
  });

  it('rejects a shipment already owned by another Mercado Livre account', async () => {
    db.mercadoLivreShipment.findUnique.mockResolvedValue({
      id: 'shipment-db-1',
      accountId: 'account-other',
      mlShipmentId: '987654321',
      mlOrderId: 'order-1',
    });

    await expect(shipmentService.getShipment('account-1', '987654321'))
      .rejects.toThrow('SHIPMENT_ACCOUNT_MISMATCH');
    expect(db.mercadoLivreShipment.update).not.toHaveBeenCalled();
    expect(db.mercadoLivreShipment.create).not.toHaveBeenCalled();
  });

  it('stores an explicit empty order link when the current API response omits order_id', async () => {
    await shipmentService.getShipment('account-1', '987654321');

    expect(mockGetShipment).toHaveBeenCalledWith('987654321');
    expect(db.mercadoLivreShipment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        accountId: 'account-1',
        mlShipmentId: '987654321',
        mlOrderId: '',
        status: 'ready_to_ship',
      }),
    });
  });

  it('preserves a known order association when a later shipment response omits order_id', async () => {
    db.mercadoLivreShipment.findUnique.mockResolvedValue({
      id: 'shipment-db-1',
      accountId: 'account-1',
      mlShipmentId: '987654321',
      mlOrderId: 'order-1',
    });

    await shipmentService.getShipment('account-1', '987654321');

    expect(db.mercadoLivreShipment.update).toHaveBeenCalledWith({
      where: { mlShipmentId: '987654321' },
      data: expect.objectContaining({ mlOrderId: 'order-1', status: 'ready_to_ship' }),
    });
  });
});
