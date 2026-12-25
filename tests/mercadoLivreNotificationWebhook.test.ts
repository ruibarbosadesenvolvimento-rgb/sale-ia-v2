import express from 'express';
import request from 'supertest';

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    mercadoLivreWebhookEvent: {
      create: jest.fn(),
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
    db.mercadoLivreWebhookEvent.create.mockRejectedValue(new Error('database unavailable'));

    const response = await request(app).post('/webhooks').send(payload);

    expect(response.status).toBe(503);
    expect(response.text).toBe('WEBHOOK_PERSISTENCE_FAILED');
  });

  it('stores a later notification as a new event even when an earlier event was processed', async () => {
    db.mercadoLivreWebhookEvent.create.mockResolvedValue({ id: 'event-2' });

    const response = await request(app).post('/webhooks').send(payload);

    expect(response.status).toBe(200);
    expect(db.mercadoLivreWebhookEvent.create).toHaveBeenCalledTimes(1);
    expect(db.mercadoLivreWebhookEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        topic: 'items',
        resourceId: payload.resource,
        processed: false,
        payload: expect.stringContaining('"user_id":"123456789"'),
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
    expect(db.mercadoLivreWebhookEvent.create).not.toHaveBeenCalled();
  });

  it('rejects resources outside the official Mercado Livre API host', async () => {
    const response = await request(app)
      .post('/webhooks')
      .send({ ...payload, resource: 'https://example.com/items/MLB123456' });

    expect(response.status).toBe(400);
    expect(db.mercadoLivreWebhookEvent.create).not.toHaveBeenCalled();
  });
  it('accepts the official relative resource path and stores a canonical API URL', async () => {
    db.mercadoLivreWebhookEvent.create.mockResolvedValue({ id: 'event-relative' });

    const response = await request(app).post('/webhooks').send({
      ...payload,
      resource: '/items/MLB123456',
    });

    expect(response.status).toBe(200);
    expect(db.mercadoLivreWebhookEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        resourceId: 'https://api.mercadolibre.com/items/MLB123456',
        processed: false,
      }),
    });
  });

  it('rejects insecure, credentialed, non-standard-port and traversal resources', async () => {
    for (const resource of [
      'http://api.mercadolibre.com/items/MLB123456',
      'https://user:pass@api.mercadolibre.com/items/MLB123456',
      'https://api.mercadolibre.com:8443/items/MLB123456',
      '/items/../users/123',
      '/items/%2e%2e/users/123',
      '//evil.example/items/MLB123456',
    ]) {
      const response = await request(app).post('/webhooks').send({ ...payload, resource });
      expect(response.status).toBe(400);
    }
    expect(db.mercadoLivreWebhookEvent.create).not.toHaveBeenCalled();
  });

  it('fails closed in production when the Mercado Livre application id is not configured', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    delete process.env.MERCADO_LIVRE_APP_ID;

    try {
      const response = await request(app).post('/webhooks').send(payload);
      expect(response.status).toBe(503);
      expect(response.text).toBe('WEBHOOK_NOT_CONFIGURED');
      expect(db.mercadoLivreWebhookEvent.create).not.toHaveBeenCalled();
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  });

});