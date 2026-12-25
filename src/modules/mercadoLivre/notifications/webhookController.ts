// src/modules/mercadoLivre/notifications/webhookController.ts
import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';

const MAX_TOPIC_LENGTH = 80;
const MAX_RESOURCE_LENGTH = 500;

function normalizeResource(resource: unknown) {
  if (typeof resource !== 'string') throw new Error('INVALID_WEBHOOK_RESOURCE');
  const raw = resource.trim();
  if (!raw || raw.length > MAX_RESOURCE_LENGTH || raw.includes(String.fromCharCode(92)) || raw.startsWith('//')) {
    throw new Error('INVALID_WEBHOOK_RESOURCE');
  }

  try {
    // Mercado Livre sends resource as a relative path (for example /orders/123).
    const url = raw.startsWith('/')
      ? new URL(raw, 'https://api.mercadolibre.com')
      : new URL(raw);
    const rawPath = raw.startsWith('/')
      ? raw.split(/[?#]/)[0]
      : raw.replace(/^https:\/\/api\.mercadolibre\.com/i, '').split(/[?#]/)[0];
    const rawSegments = rawPath.split('/').filter(Boolean);
    if (rawSegments.some(segment => segment === '.' || segment === '..' || segment.toLowerCase().includes('%2e'))) {
      throw new Error('INVALID_WEBHOOK_RESOURCE');
    }
    if (url.protocol !== 'https:' ||
        url.hostname !== 'api.mercadolibre.com' ||
        url.port ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname.length < 2) {
      throw new Error('INVALID_WEBHOOK_RESOURCE');
    }
    return url.toString();
  } catch {
    throw new Error('INVALID_WEBHOOK_RESOURCE');
  }
}
function normalizeTopic(topic: unknown) {
  if (typeof topic !== 'string' || !/^[a-z0-9_.-]{1,80}$/i.test(topic)) {
    throw new Error('INVALID_WEBHOOK_TOPIC');
  }
  return topic.slice(0, MAX_TOPIC_LENGTH);
}

function normalizeUserId(userId: unknown) {
  const value = String(userId ?? '');
  if (!/^\d{1,30}$/.test(value)) throw new Error('INVALID_WEBHOOK_USER');
  return value;
}

export const handleWebhook = async (req: Request, res: Response) => {
  // Mercado Livre exige resposta rápida; validação e persistência são mantidas leves.
  let topic: string;
  let resourceId: string;
  let userId: string;

  try {
    topic = normalizeTopic(req.body?.topic);
    resourceId = normalizeResource(req.body?.resource);
    userId = normalizeUserId(req.body?.user_id);
    const configuredAppId = (process.env.MERCADO_LIVRE_APP_ID || '').trim();
    const notificationAppId = String(req.body?.application_id ?? '').trim();
    if (!configuredAppId && process.env.NODE_ENV === 'production') {
      return res.status(503).send('WEBHOOK_NOT_CONFIGURED');
    }
    if (configuredAppId && notificationAppId !== configuredAppId) {
      throw new Error('INVALID_WEBHOOK_APPLICATION');
    }
  } catch {
    return res.status(400).send('INVALID_WEBHOOK');
  }

  try {
    // Persistir antes do ACK: se o banco estiver indisponível, responder 5xx
    // para que o Mercado Livre possa reenviar a notificação.
    const payload = JSON.stringify({
      topic,
      resource: resourceId,
      user_id: userId,
      application_id: String(req.body?.application_id ?? '').slice(0, 40),
      sent: req.body?.sent,
      attempts: req.body?.attempts,
    });

    // Cada entrega recebe seu próprio registro. O provedor pode notificar
    // várias alterações do mesmo recurso; reutilizar uma linha processada (ou
    // em processamento) cria uma condição de corrida e pode perder atualizações.
    await prisma.mercadoLivreWebhookEvent.create({
      data: {
        topic,
        resourceId,
        payload,
        processed: false,
      }
    });

    return res.status(200).send('OK');
  } catch (error) {
    console.error('[ML Webhook] Falha ao registrar evento', {
      requestId: (req as any).requestId,
      code: error instanceof Error ? error.message : 'WEBHOOK_PERSISTENCE_FAILED'
    });
    return res.status(503).send('WEBHOOK_PERSISTENCE_FAILED');
  }
};
