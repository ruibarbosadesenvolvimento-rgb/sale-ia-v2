import express from 'express';
import request from 'supertest';
import { adminAuthorization } from '../src/middlewares/security';

const app = express();
app.use(adminAuthorization);
app.get('/admin', (_req, res) => res.json({ success: true }));

describe('admin authorization key/header pairs', () => {
  const previousSaleKey = process.env.SALE_IA_ADMIN_KEY;
  const previousAffiliateKey = process.env.AFFILIATE_ADMIN_KEY;

  beforeAll(() => {
    process.env.SALE_IA_ADMIN_KEY = 'sale-admin-key-test-123456';
    process.env.AFFILIATE_ADMIN_KEY = 'affiliate-admin-key-test-123456';
  });

  afterAll(() => {
    if (previousSaleKey === undefined) delete process.env.SALE_IA_ADMIN_KEY;
    else process.env.SALE_IA_ADMIN_KEY = previousSaleKey;
    if (previousAffiliateKey === undefined) delete process.env.AFFILIATE_ADMIN_KEY;
    else process.env.AFFILIATE_ADMIN_KEY = previousAffiliateKey;
  });

  it('accepts the Sale-IA key only through its matching header', async () => {
    const response = await request(app)
      .get('/admin')
      .set('x-sale-ia-admin-key', 'sale-admin-key-test-123456');
    expect(response.status).toBe(200);
  });

  it('accepts the affiliate key only through its matching header', async () => {
    const response = await request(app)
      .get('/admin')
      .set('x-affiliate-admin-key', 'affiliate-admin-key-test-123456');
    expect(response.status).toBe(200);
  });

  it('rejects mismatched key/header combinations', async () => {
    const response = await request(app)
      .get('/admin')
      .set('x-affiliate-admin-key', 'sale-admin-key-test-123456');
    expect(response.status).toBe(401);
    expect(response.body.error).toBe('ADMIN_UNAUTHORIZED');
  });

  it('rejects requests without an admin key', async () => {
    const response = await request(app).get('/admin');
    expect(response.status).toBe(401);
  });
});
