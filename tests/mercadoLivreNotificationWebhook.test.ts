import express from 'express';
import request from 'supertest';

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    mercadoLivreWebhookEvent: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  },
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { handleWebhook } from '../src/modules/mercadoLivre/notifications/webhookController';

const db = prisma as any;
const app = express();
app.use(express.json());
app.post('/webhooks', handleWebhook);

const payload = {
  topic: 'items',
  resource: 'https://api.mercadolibre.com/items/MLB123456',
  user_id: 123456789,
  application_id: 'app-123',
};

describe('Mercado Livre notification webhook durability', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.MERCADO_LIVRE_APP_ID;
  });

  it('returns 200 only after the event has been persisted', async () => {
    db.mercadoLivreWebhookEvent.findFirst.mockResolvedValue(null);
    db.mercadoLivreWebhookEvent.create.mockResolvedValue({ id: 'event-1' });

    const response = await request(app).post('/webhooks').send(payload);

    expect(db.mercadoLivreWebhookEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        topic: 'items',
        resourceId: payload.resource,
        processed: false,
        payload: expect.stringContaining('"user_id":"123456789"'),
      }),
    });
    expect(response.status).toBe(200);
    expect(response.text).toBe('OK');
  });

  it('returns 503 when persistence fails so the provider can retry', async () => {
    db.mercadoLivreWebhookEvent.findFirst.mockRejectedValue(new Error('database unavailable'));

    const response = await request(app).post('/webhooks').send(payload);

    expect(response.status).toBe(503);
    expect(response.text).toBe('WEBHOOK_PERSISTENCE_FAILED');
  });

  it('requeues a later notification for a resource that was already processed', async () => {
    db.mercadoLivreWebhookEvent.findFirst.mockResolvedValue({
      id: 'event-1',
      processed: true,
    });

    const response = await request(app).post('/webhooks').send(payload);

    expect(response.status).toBe(200);
    expect(db.mercadoLivreWebhookEvent.create).not.toHaveBeenCalled();
    expect(db.mercadoLivreWebhookEvent.update).toHaveBeenCalledWith({
      where: { id: 'event-1' },
      data: expect.objectContaining({
        processed: false,
        processedAt: null,
        payload: expect.stringContaining('"user_id":"123456789"'),
        createdAt: expect.any(Date),
      }),
    });
  });

  it('rejects a missing or mismatched application id when one is configured', async () => {
    process.env.MERCADO_LIVRE_APP_ID = 'app-expected';

    const missing = await request(app).post('/webhooks').send({
      ...payload,
      application_id: undefined,
    });
    const mismatched = await request(app).post('/webhooks').send({
      ...payload,
      application_id: 'app-attacker',
    });

    expect(missing.status).toBe(400);
    expect(mismatched.status).toBe(400);
    expect(db.mercadoLivreWebhookEvent.findFirst).not.toHaveBeenCalled();
  });

  it('rejects resources outside the official Mercado Livre API host', async () => {
    const response = await request(app)
      .post('/webhooks')
      .send({ ...payload, resource: 'https://example.com/items/MLB123456' });

    expect(response.status).toBe(400);
    expect(db.mercadoLivreWebhookEvent.findFirst).not.toHaveBeenCalled();
  });
});
