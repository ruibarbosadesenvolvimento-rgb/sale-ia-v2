import express from 'express';
import request from 'supertest';

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    affiliateTransaction: { findUnique: jest.fn(), create: jest.fn() },
    affiliateNetwork: { upsert: jest.fn() },
    affiliateProduct: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    affiliate: { findFirst: jest.fn() },
    affiliateSale: { create: jest.fn() },
    $transaction: jest.fn(),
  },
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { handleAffiliateWebhook } from '../src/modules/afiliados-ia/controllers/webhook.controller';

const db = prisma as any;
const app = express();
app.use(express.json());
app.post('/webhook/:provider', handleAffiliateWebhook);

const payload = {
  transaction_id: 'provider-tx-123456',
  product_id: 'product-123',
  product_name: 'Produto de teste',
  amount: 100,
  commission: 25,
  status: 'APPROVED',
  customer_email: 'private@example.com',
};

describe('affiliate webhook financial input and idempotency', () => {
  const previousKey = process.env.AFFILIATE_WEBHOOK_KEY;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.AFFILIATE_WEBHOOK_KEY = 'affiliate-webhook-test-secret';
    db.affiliateTransaction.findUnique.mockResolvedValue(null);
    db.affiliateNetwork.upsert.mockResolvedValue({ id: 'network-1' });
    db.affiliateProduct.findFirst.mockResolvedValue(null);
    db.affiliateProduct.create.mockResolvedValue({ id: 'product-db-1' });
    db.affiliate.findFirst.mockResolvedValue(null);
    db.affiliateTransaction.create.mockResolvedValue({ id: 'transaction-db-1' });
    db.$transaction.mockImplementation(async (callback: (tx: any) => Promise<unknown>) => callback(db));
  });

  afterAll(() => {
    if (previousKey === undefined) delete process.env.AFFILIATE_WEBHOOK_KEY;
    else process.env.AFFILIATE_WEBHOOK_KEY = previousKey;
  });

  it('rejects missing or invalid webhook secrets', async () => {
    const missing = await request(app).post('/webhook/hotmart').send(payload);
    const invalid = await request(app).post('/webhook/hotmart').set('x-affiliate-webhook-key', 'wrong').send(payload);
    expect(missing.status).toBe(401);
    expect(invalid.status).toBe(401);
    expect(db.affiliateTransaction.findUnique).not.toHaveBeenCalled();
  });

  it('requires an explicit commission instead of inventing a percentage', async () => {
    const response = await request(app)
      .post('/webhook/hotmart')
      .set('x-affiliate-webhook-key', 'affiliate-webhook-test-secret')
      .send({ ...payload, commission: undefined });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('AFFILIATE_COMMISSION_INVALID');
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('validates amounts, product IDs and status before persistence', async () => {
    const invalidAmount = await request(app).post('/webhook/hotmart')
      .set('x-affiliate-webhook-key', 'affiliate-webhook-test-secret')
      .send({ ...payload, amount: 0 });
    const invalidProduct = await request(app).post('/webhook/hotmart')
      .set('x-affiliate-webhook-key', 'affiliate-webhook-test-secret')
      .send({ ...payload, product_id: '' });
    const missingStatus = await request(app).post('/webhook/hotmart')
      .set('x-affiliate-webhook-key', 'affiliate-webhook-test-secret')
      .send({ ...payload, status: undefined });

    expect(invalidAmount.status).toBe(400);
    expect(invalidProduct.status).toBe(400);
    expect(missingStatus.status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('persists the actual commission and a sanitized payload without customer PII', async () => {
    const response = await request(app)
      .post('/webhook/Hotmart')
      .set('x-affiliate-webhook-key', 'affiliate-webhook-test-secret')
      .send(payload);

    expect(response.status).toBe(200);
    expect(response.body.idempotent).toBe(false);
    expect(db.affiliateNetwork.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { slug: 'hotmart' },
    }));
    const createCall = db.affiliateTransaction.create.mock.calls[0][0];
    expect(createCall.data.commission).toBe(25);
    expect(createCall.data.rawPayload).toContain('"commission":25');
    expect(createCall.data.rawPayload).not.toContain('private@example.com');
    expect(db.affiliateSale.create).not.toHaveBeenCalled();
  });

  it('returns an idempotent response for the same transaction and rejects conflicting replays', async () => {
    db.affiliateTransaction.findUnique.mockResolvedValueOnce({
      id: 'transaction-existing',
      provider: 'hotmart',
      amount: 100,
      commission: 25,
      status: 'APPROVED',
      produto: { externalId: 'product-123' },
    });

    const duplicate = await request(app)
      .post('/webhook/hotmart')
      .set('x-affiliate-webhook-key', 'affiliate-webhook-test-secret')
      .send(payload);

    expect(duplicate.status).toBe(200);
    expect(duplicate.body.idempotent).toBe(true);
    expect(db.$transaction).not.toHaveBeenCalled();

    db.affiliateTransaction.findUnique.mockResolvedValueOnce({
      id: 'transaction-existing',
      provider: 'hotmart',
      amount: 99,
      commission: 25,
      status: 'APPROVED',
      produto: { externalId: 'product-123' },
    });
    const conflict = await request(app)
      .post('/webhook/hotmart')
      .set('x-affiliate-webhook-key', 'affiliate-webhook-test-secret')
      .send(payload);
    expect(conflict.status).toBe(409);
    expect(conflict.body.error).toBe('AFFILIATE_TRANSACTION_CONFLICT');
  });
});
