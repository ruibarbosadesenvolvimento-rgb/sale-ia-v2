import { prisma } from '../lib/prisma';
import { MercadoLivreClient } from '../api/mercadoLivreClient';
import { tokenService } from '../auth/tokenService';

const SUPPORTED_TOPICS = ['items', 'orders_v2', 'shipments'] as const;
type SupportedTopic = typeof SUPPORTED_TOPICS[number];

type RecoveryInput = {
  accountId: string;
  topic: SupportedTopic;
  siteId?: string;
  offset?: number;
  limit?: number;
};

function boundedInteger(value: unknown, fallback: number, max: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? Math.min(parsed, max) : fallback;
}

function normalizeResource(raw: unknown, topic: SupportedTopic): string {
  if (typeof raw !== 'string') throw new Error('MISSED_FEED_RESOURCE_INVALID');
  const value = raw.trim();
  if (!value || value.length > 500 || value.includes(String.fromCharCode(92)) || value.startsWith('//')) {
    throw new Error('MISSED_FEED_RESOURCE_INVALID');
  }

  try {
    const url = value.startsWith('/')
      ? new URL(value, 'https://api.mercadolibre.com')
      : new URL(value);
    const rawPath = value.startsWith('/')
      ? value.split(/[?#]/)[0]
      : value.replace(/^https:\/\/api\.mercadolibre\.com/i, '').split(/[?#]/)[0];
    if (rawPath.split('/').some(part => part === '.' || part === '..' || part.toLowerCase().includes('%2e'))) {
      throw new Error('MISSED_FEED_RESOURCE_INVALID');
    }
    if (url.protocol !== 'https:' || url.hostname !== 'api.mercadolibre.com' ||
        url.port || url.username || url.password || url.search || url.hash) {
      throw new Error('MISSED_FEED_RESOURCE_INVALID');
    }

    const parts = url.pathname.split('/').filter(Boolean);
    const collection = topic === 'items' ? 'items' : topic === 'orders_v2' ? 'orders' : 'shipments';
    if (parts.length !== 2 || parts[0] !== collection) throw new Error('MISSED_FEED_RESOURCE_INVALID');
    const idValid = topic === 'items'
      ? /^[A-Za-z0-9_-]{1,40}$/.test(parts[1])
      : /^[0-9]{1,30}$/.test(parts[1]);
    if (!idValid) throw new Error('MISSED_FEED_RESOURCE_INVALID');
    return url.toString();
  } catch {
    throw new Error('MISSED_FEED_RESOURCE_INVALID');
  }
}

export class MercadoLivreMissedFeedsRecoveryService {
  async recover(input: RecoveryInput) {
    const accountId = typeof input.accountId === 'string' ? input.accountId.trim() : '';
    if (!accountId) throw new Error('ACCOUNT_ID_REQUIRED');
    if (!SUPPORTED_TOPICS.includes(input.topic)) throw new Error('MISSED_FEED_TOPIC_UNSUPPORTED');

    const appId = (process.env.MERCADO_LIVRE_APP_ID || '').trim();
    if (!/^[0-9]{1,30}$/.test(appId)) throw new Error('MERCADO_LIVRE_APP_ID_REQUIRED');

    let siteId: string | undefined;
    if (input.topic === 'items') {
      siteId = String(input.siteId || '').trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(siteId)) throw new Error('MISSED_FEED_SITE_ID_REQUIRED');
    }

    const offset = boundedInteger(input.offset, 0, 100000);
    const limit = Math.max(1, boundedInteger(input.limit, 10, 50));

    const account = await prisma.mercadoLivreAccount.findUnique({ where: { id: accountId } });
    if (!account || !account.isActive) throw new Error('ACCOUNT_NOT_ACTIVE');
    const mlUserId = String(account.mlUserId || '');
    if (!/^[0-9]{1,30}$/.test(mlUserId)) throw new Error('ACCOUNT_USER_ID_INVALID');

    const token = await tokenService.getValidToken(accountId);
    const client = new MercadoLivreClient(token, () => tokenService.getValidToken(accountId));
    const params: Record<string, unknown> = { app_id: appId, topic: input.topic, offset, limit };
    if (siteId) params.site_id = siteId;
    const response = await client.get<{ messages?: any[] }>('/missed_feeds', params);
    const messages = Array.isArray(response?.messages) ? response.messages : [];

    let inserted = 0;
    let duplicates = 0;
    let ignored = 0;

    for (const message of messages) {
      try {
        const eventId = typeof message?._id === 'string' ? message._id.trim().slice(0, 200) : '';
        const messageUserId = String(message?.user_id ?? '');
        const messageAppId = String(message?.application_id ?? '');
        const messageTopic = String(message?.topic ?? '');
        if (!eventId || messageUserId !== mlUserId || messageAppId !== appId || messageTopic !== input.topic) {
          ignored++;
          continue;
        }

        const resourceId = normalizeResource(message.resource, input.topic);
        const payload = JSON.stringify({
          topic: input.topic,
          resource: resourceId,
          user_id: mlUserId,
          application_id: appId,
          missed_feed_id: eventId,
          sent: typeof message.sent === 'string' ? message.sent.slice(0, 80) : null,
          attempts: Number.isFinite(Number(message.attempts)) ? Number(message.attempts) : null,
        });

        const existing = await prisma.mercadoLivreWebhookEvent.findFirst({
          where: { topic: input.topic, resourceId, payload },
          select: { id: true },
        });
        if (existing) {
          duplicates++;
          continue;
        }

        await prisma.mercadoLivreWebhookEvent.create({
          data: {
            topic: input.topic,
            resourceId,
            payload,
            processed: false,
          },
        });
        inserted++;
      } catch {
        ignored++;
      }
    }

    return {
      accountId,
      topic: input.topic,
      siteId: siteId || null,
      offset,
      limit,
      received: messages.length,
      inserted,
      duplicates,
      ignored,
    };
  }
}

export const mercadoLivreMissedFeedsRecoveryService = new MercadoLivreMissedFeedsRecoveryService();
