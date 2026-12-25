const mockPrisma: any = {
  $transaction: jest.fn(),
  afiliadoPublicacao: { findUnique: jest.fn() },
};
const mockTx: any = {
  afiliadoPublicacao: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
  afiliadoProduto: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
};

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({ prisma: mockPrisma }));

import { HotmartWebhookService } from '../src/modules/afiliados-ia/services/hotmart-webhook.service';

const approvedEvent = {
  event: 'PURCHASE_APPROVED',
  data: { transaction: {
    hid: 'hotmart-tx-1',
    product: { id: 'product-external-1', name: 'Produto Real' },
    price: { value: 120 },
    commission: { value: 36 },
  } },
};

describe('Hotmart webhook financial idempotency', () => {
  const service = new HotmartWebhookService();

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(mockTx));
    mockTx.afiliadoPublicacao.findUnique.mockResolvedValue(null);
    mockTx.afiliadoPublicacao.findFirst.mockResolvedValue(null);
    mockTx.afiliadoProduto.findFirst.mockResolvedValue({ id: 'product-1', vendasConfirmadas: 0, comissaoTotal: 0 });
    mockTx.afiliadoProduto.create.mockResolvedValue({ id: 'product-1', vendasConfirmadas: 0, comissaoTotal: 0 });
    mockTx.afiliadoPublicacao.create.mockResolvedValue({ id: 'sale-1', comissaoGerada: 36 });
    mockTx.afiliadoProduto.update.mockResolvedValue({ id: 'product-1' });
  });

  it('writes the unique event key and sale totals in one transaction', async () => {
    const result = await service.processarEvento(approvedEvent);
    expect(result).toMatchObject({ recebido: true, vendaId: 'sale-1' });
    expect(result).not.toHaveProperty('duplicado');

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mockTx.afiliadoPublicacao.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ externalEventKey: 'hotmart:hotmart-tx-1', comissaoGerada: 36 }),
    }));
    expect(mockTx.afiliadoProduto.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { vendasConfirmadas: { increment: 1 }, comissaoTotal: { increment: 36 } },
    }));
  });

  it('does not count a repeated or previously stored event twice', async () => {
    mockTx.afiliadoPublicacao.findUnique.mockResolvedValue({ id: 'sale-existing', comissaoGerada: 36 });

    await expect(service.processarEvento(approvedEvent)).resolves.toMatchObject({ duplicado: true, vendaId: 'sale-existing' });
    expect(mockTx.afiliadoPublicacao.create).not.toHaveBeenCalled();
    expect(mockTx.afiliadoProduto.update).not.toHaveBeenCalled();
  });

  it('turns a unique-key race into the existing sale response', async () => {
    mockPrisma.$transaction.mockRejectedValueOnce({ code: 'P2002' });
    mockPrisma.afiliadoPublicacao.findUnique.mockResolvedValue({ id: 'sale-winner', comissaoGerada: 36 });

    await expect(service.processarEvento(approvedEvent)).resolves.toMatchObject({ duplicado: true, vendaId: 'sale-winner' });
  });

  it('rejects malformed IDs and financial values before writes', async () => {
    await expect(service.processarEvento({ event: 'PURCHASE_APPROVED', data: { transaction: { price: { value: 1 } } } }))
      .rejects.toThrow('HOTMART_TRANSACTION_ID_REQUIRED');
    await expect(service.processarEvento({ ...approvedEvent, data: { transaction: { ...approvedEvent.data.transaction, commission: { value: -1 } } } }))
      .rejects.toThrow('HOTMART_AMOUNT_INVALID');
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('reverses product totals once when a refund event is retried', async () => {
    mockTx.afiliadoPublicacao.findFirst.mockResolvedValue({
      id: 'sale-1', produtoId: 'product-1', vendasConfirmadas: 1, comissaoGerada: 36,
    });
    mockTx.afiliadoPublicacao.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    mockTx.afiliadoProduto.findUnique.mockResolvedValue({ id: 'product-1', vendasConfirmadas: 1, comissaoTotal: 36 });

    const event = { event: 'PURCHASE_REFUNDED', data: { transaction: { hid: 'hotmart-tx-1' } } };
    await service.processarEvento(event);
    await expect(service.processarEvento(event)).resolves.toMatchObject({ duplicado: true });

    expect(mockTx.afiliadoProduto.update).toHaveBeenCalledTimes(1);
    expect(mockTx.afiliadoProduto.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { vendasConfirmadas: { decrement: 1 }, comissaoTotal: { decrement: 36 } },
    }));
  });
});
