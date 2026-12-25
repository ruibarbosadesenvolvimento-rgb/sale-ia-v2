jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    affiliateAction: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    affiliateProduct: { findUnique: jest.fn() },
    affiliateCampaign: { findUnique: jest.fn(), findFirst: jest.fn() },
  },
}));

jest.mock('../src/services/affiliateIntelligenceService', () => ({
  affiliateIntelligenceService: { createCampaign: jest.fn() },
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { affiliateActionService } from '../src/services/affiliateActionService';

const db = prisma as any;

describe('affiliate action execution concurrency guard', () => {
  const approvedAction = {
    id: 'action-1',
    status: 'APPROVED',
    type: 'CREATE_CAMPAIGN',
    payload: JSON.stringify({ productId: 'product-1' }),
    campaignId: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    db.affiliateAction.findUnique.mockResolvedValue(approvedAction);
    db.affiliateAction.updateMany.mockResolvedValue({ count: 1 });
    db.affiliateAction.update.mockResolvedValue({ id: 'action-1', status: 'EXECUTED' });
    db.affiliateProduct.findUnique.mockResolvedValue({ id: 'product-1', name: 'Produto teste' });
    db.affiliateCampaign.findFirst.mockResolvedValue({ id: 'campaign-1', name: 'Produto teste - campanha de vendas' });
  });

  it('claims an approved action atomically before marking it executed', async () => {
    const result = await affiliateActionService.execute('action-1');

    expect(db.affiliateAction.updateMany).toHaveBeenCalledWith({
      where: { id: 'action-1', status: 'APPROVED' },
      data: { status: 'EXECUTING' },
    });
    expect(db.affiliateAction.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'action-1' },
      data: expect.objectContaining({ status: 'EXECUTED' }),
    }));
    expect(result.status).toBe('EXECUTED');
  });

  it('does not execute an already completed action again', async () => {
    db.affiliateAction.findUnique.mockResolvedValueOnce({ ...approvedAction, status: 'EXECUTED' });

    const result = await affiliateActionService.execute('action-1');

    expect(result.status).toBe('EXECUTED');
    expect(db.affiliateAction.updateMany).not.toHaveBeenCalled();
  });

  it('returns a conflict when another worker already claimed the action', async () => {
    db.affiliateAction.updateMany.mockResolvedValue({ count: 0 });
    db.affiliateAction.findUnique
      .mockResolvedValueOnce(approvedAction)
      .mockResolvedValueOnce({ ...approvedAction, status: 'EXECUTING' });

    await expect(affiliateActionService.execute('action-1')).rejects.toThrow('ACTION_ALREADY_EXECUTING');
    expect(db.affiliateAction.update).not.toHaveBeenCalled();
  });

  it('releases the claim back to APPROVED when execution fails', async () => {
    db.affiliateAction.findUnique.mockResolvedValueOnce({
      ...approvedAction,
      payload: '{invalid-json',
    });

    await expect(affiliateActionService.execute('action-1')).rejects.toThrow('ACTION_PAYLOAD_INVALID');

    expect(db.affiliateAction.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'action-1', status: 'EXECUTING' },
      data: { status: 'APPROVED' },
    });
  });

  it('keeps external affiliation operations in MANUAL_REQUIRED state', async () => {
    db.affiliateAction.findUnique.mockResolvedValueOnce({
      ...approvedAction,
      type: 'REQUEST_AFFILIATION',
      payload: JSON.stringify({ network: 'partner-network' }),
    });
    db.affiliateAction.update.mockResolvedValue({ id: 'action-1', status: 'MANUAL_REQUIRED' });

    const result = await affiliateActionService.execute('action-1');

    expect(result.status).toBe('MANUAL_REQUIRED');
    expect(db.affiliateAction.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'MANUAL_REQUIRED' }),
    }));
  });
});
