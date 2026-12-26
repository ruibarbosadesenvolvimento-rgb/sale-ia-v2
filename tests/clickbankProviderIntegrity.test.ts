import { ClickBankProvider } from '../src/modules/afiliados-ia/providers/ClickBankProvider';

describe('ClickBankProvider data integrity', () => {
  const originalKey = process.env.CLICKBANK_API_KEY;
  const originalNickname = process.env.CLICKBANK_NICKNAME;
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    process.env.CLICKBANK_API_KEY = 'test-api-key';
    process.env.CLICKBANK_NICKNAME = 'rui-affiliate';
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
    if (originalKey === undefined) delete process.env.CLICKBANK_API_KEY;
    else process.env.CLICKBANK_API_KEY = originalKey;
    if (originalNickname === undefined) delete process.env.CLICKBANK_NICKNAME;
    else process.env.CLICKBANK_NICKNAME = originalNickname;
  });

  it('imports only offers with real IDs, names, prices, commission rates and vendor slugs', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify({ products: [
        { productCode: 'P-100', name: 'Offer One', vendor: 'vendor-one', price: 129.9, commissionPercent: 55 },
        { productCode: 'P-200', name: 'Missing Commission', vendor: 'vendor-two', price: 99 },
        { name: 'Missing ID', vendor: 'vendor-three', price: 89, commissionPercent: 50 },
        { productCode: 'P-400', name: 'Zero Price', vendor: 'vendor-four', price: 0, commissionPercent: 50 },
      ] }),
    } as any);

    const result = await new ClickBankProvider().fetchOffers();

    expect(result).toEqual([expect.objectContaining({
      externalId: 'P-100', name: 'Offer One', vendor: 'vendor-one',
      price: 129.9, commissionPercent: 55,
    })]);
    expect(result[0]).not.toHaveProperty('raw');
  });

  it('returns no offers when the provider returns XML or an unsupported payload', async () => {
    fetchMock.mockResolvedValue({ ok: true, text: async () => '<products></products>' } as any);
    await expect(new ClickBankProvider().fetchOffers()).resolves.toEqual([]);
  });

  it('rejects unsupported webhook event types and invalid commissions', async () => {
    const provider = new ClickBankProvider();
    await expect(provider.processWebhook({
      transactionType: 'UNKNOWN', receipt: 'receipt-1', vendor: 'vendor-one',
      totalAmount: '100', affiliateCommission: '20',
    })).rejects.toThrow('CLICKBANK_WEBHOOK_EVENT_UNSUPPORTED');

    await expect(provider.processWebhook({
      transactionType: 'SALE', receipt: 'receipt-2', vendor: 'vendor-one',
      totalAmount: '100', affiliateCommission: '120',
    })).rejects.toThrow('CLICKBANK_WEBHOOK_AMOUNT_INVALID');
  });

  it('normalizes valid ClickBank sale and refund events without guessing amounts', async () => {
    const provider = new ClickBankProvider();
    await expect(provider.processWebhook({
      transactionType: 'SALE', receipt: 'receipt-3', vendor: 'vendor-one',
      affiliate: 'rui-affiliate', totalAmount: '100', affiliateCommission: '35',
    })).resolves.toMatchObject({
      externalId: 'receipt-3', offerExternalId: 'vendor-one',
      affiliateExternalId: 'rui-affiliate', amount: 100, commission: 35, status: 'CONFIRMED',
    });

    await expect(provider.processWebhook({
      transactionType: 'REFUND', receipt: 'receipt-3', vendor: 'vendor-one',
      totalAmount: '100', affiliateCommission: '35',
    })).resolves.toMatchObject({ status: 'REFUNDED' });
  });
});
