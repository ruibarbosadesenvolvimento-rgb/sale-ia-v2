import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { affiliateNetworkSecurityService } from '../../../services/affiliateNetworkSecurityService';

const BASE_URL = 'https://partner.shopeemobile.com';
const AUTH_PATH = '/api/v2/shop/auth_partner';
const TOKEN_PATH = '/api/v2/auth/token/get';
const REFRESH_PATH = '/api/v2/auth/access_token/get';
const NETWORK_SLUG = 'shopee-seller-open-api';
const STATE_TTL_MS = 5 * 60 * 1000;
const REFRESH_LOCK_TTL_MS = 25_000;
const REFRESH_WAIT_MS = 20_000;
const REFRESH_POLL_MS = 250;

type StoredTokens = {
  partnerId: number;
  partnerKey: string;
  shopId: number;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: number;
  refreshTokenExpiresAt: number;
};

const refreshes = new Map<string, Promise<StoredTokens>>();

function partnerConfig() {
  const partnerId = Number(process.env.SHOPEE_PARTNER_ID);
  const partnerKey = String(process.env.SHOPEE_PARTNER_KEY || '').trim();
  const redirectUri = String(process.env.SHOPEE_SELLER_REDIRECT_URI || '').trim();
  if (!Number.isSafeInteger(partnerId) || partnerId <= 0 || partnerKey.length < 8 || !redirectUri) {
    throw new Error('SHOPEE_SELLER_OAUTH_NOT_CONFIGURED');
  }
  let parsed: URL;
  try { parsed = new URL(redirectUri); } catch { throw new Error('SHOPEE_SELLER_REDIRECT_URI_INVALID'); }
  if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(parsed.hostname)) {
    throw new Error('SHOPEE_SELLER_REDIRECT_URI_INVALID');
  }
  return { partnerId, partnerKey, redirectUri };
}

function sign(path: string, timestamp: number, partnerId: number, partnerKey: string, token = '', shopId = 0) {
  const base = String(partnerId) + path + String(timestamp) + token + (shopId ? String(shopId) : '');
  return crypto.createHmac('sha256', partnerKey).update(base).digest('hex');
}

async function postSigned(path: string, body: Record<string, unknown>, token = '', shopId = 0) {
  const { partnerId, partnerKey } = partnerConfig();
  const timestamp = Math.floor(Date.now() / 1000);
  const url = new URL(BASE_URL + path);
  url.searchParams.set('partner_id', String(partnerId));
  url.searchParams.set('timestamp', String(timestamp));
  url.searchParams.set('sign', sign(path, timestamp, partnerId, partnerKey, token, shopId));
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...body, partner_id: partnerId }),
      signal: AbortSignal.timeout(15000),
    });
  } catch { throw new Error('SHOPEE_SELLER_OAUTH_NETWORK_ERROR'); }
  if (!response.ok) throw new Error(response.status === 429 ? 'SHOPEE_SELLER_RATE_LIMITED' : 'SHOPEE_SELLER_OAUTH_API_UNAVAILABLE');
  let payload: any;
  try { payload = await response.json(); } catch { throw new Error('SHOPEE_SELLER_INVALID_RESPONSE'); }
  if (!payload || typeof payload !== 'object' || payload.error) {
    const error = new Error('SHOPEE_SELLER_OAUTH_REJECTED');
    Object.assign(error, { requestId: typeof payload?.request_id === 'string' ? payload.request_id : null });
    throw error;
  }
  return payload;
}

async function networkId() {
  const network = await prisma.affiliateNetwork.upsert({
    where: { slug: NETWORK_SLUG },
    update: { active: true, type: 'SELLER_INTEGRATION' },
    create: {
      name: 'Shopee Seller Open API',
      slug: NETWORK_SLUG,
      type: 'SELLER_INTEGRATION',
      status: 'CONFIGURED',
      credentialStatus: 'NOT_CONFIGURED',
      active: true,
      apiBaseUrl: BASE_URL,
    },
  });
  return network.id;
}

async function saveTokens(tokens: StoredTokens) {
  const id = await networkId();
  await affiliateNetworkSecurityService.setCredentials(id, tokens);
  return tokens;
}

async function loadTokens(): Promise<StoredTokens> {
  const id = await networkId();
  const value = await affiliateNetworkSecurityService.getCredentials(id) as Partial<StoredTokens>;
  if (!value || !Number.isSafeInteger(value.partnerId) || !value.partnerKey ||
      !Number.isSafeInteger(value.shopId) || !value.accessToken || !value.refreshToken ||
      !Number.isFinite(value.accessTokenExpiresAt) || !Number.isFinite(value.refreshTokenExpiresAt)) {
    throw new Error('SHOPEE_SELLER_CREDENTIALS_INVALID');
  }
  return value as StoredTokens;
}

export const shopeeSellerAuthService = {
  async createAuthorizationUrl() {
    const { partnerId, partnerKey, redirectUri } = partnerConfig();
    const state = crypto.randomBytes(32).toString('hex');
    const staleStates = await prisma.systemConfig.findMany({
      where: { key: { startsWith: 'shopee.oauth.state.' } },
      select: { key: true, value: true }, take: 200,
    });
    await Promise.all(staleStates.filter((item: { value: string }) => !Number.isFinite(Number(item.value)) || Number(item.value) < Date.now())
      .map((item: { key: string; value: string }) => prisma.systemConfig.deleteMany({ where: { key: item.key, value: item.value } })));
    const expiresAt = Date.now() + STATE_TTL_MS;
    const stateKey = 'shopee.oauth.state.' + crypto.createHash('sha256').update(state).digest('hex');
    await prisma.systemConfig.create({
      data: { key: stateKey, value: String(expiresAt), description: 'Shopee Seller OAuth one-time state; expires automatically on callback.' },
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const url = new URL(BASE_URL + AUTH_PATH);
    url.searchParams.set('partner_id', String(partnerId));
    url.searchParams.set('timestamp', String(timestamp));
    url.searchParams.set('sign', sign(AUTH_PATH, timestamp, partnerId, partnerKey));
    url.searchParams.set('redirect', redirectUri + (redirectUri.includes('?') ? '&' : '?') + 'state=' + state);
    return url.toString();
  },

  async completeAuthorization(code: string, shopId: number, state: string) {
    if (!/^[a-f0-9]{64}$/.test(state)) throw new Error('SHOPEE_SELLER_OAUTH_INVALID_STATE');
    const stateKey = 'shopee.oauth.state.' + crypto.createHash('sha256').update(state).digest('hex');
    const storedState = await prisma.systemConfig.findUnique({ where: { key: stateKey } });
    if (!storedState) throw new Error('SHOPEE_SELLER_OAUTH_INVALID_STATE');
    const consumed = await prisma.systemConfig.deleteMany({ where: { key: stateKey, value: storedState.value } });
    if (consumed.count !== 1 || !Number.isFinite(Number(storedState.value)) || Number(storedState.value) < Date.now()) {
      throw new Error('SHOPEE_SELLER_OAUTH_INVALID_STATE');
    }
    if (!/^[A-Za-z0-9_-]{8,4096}$/.test(code) || !Number.isSafeInteger(shopId) || shopId <= 0) {
      throw new Error('SHOPEE_SELLER_OAUTH_CALLBACK_INVALID');
    }
    const { partnerId, partnerKey } = partnerConfig();
    const payload = await postSigned(TOKEN_PATH, { code, shop_id: shopId });
    const accessToken = typeof payload.access_token === 'string' ? payload.access_token : '';
    const refreshToken = typeof payload.refresh_token === 'string' ? payload.refresh_token : '';
    const expiresIn = Number(payload.expire_in);
    if (!accessToken || !refreshToken || !Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new Error('SHOPEE_SELLER_OAUTH_TOKEN_INVALID');
    }
    await saveTokens({
      partnerId, partnerKey, shopId, accessToken, refreshToken,
      accessTokenExpiresAt: Date.now() + expiresIn * 1000,
      refreshTokenExpiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
    });
    return { shopId, connected: true };
  },

  async getValidTokens(): Promise<StoredTokens> {
    const current = await loadTokens();
    if (current.accessTokenExpiresAt > Date.now() + 60_000) return current;
    if (current.refreshTokenExpiresAt <= Date.now() + 60_000) {
      throw new Error('SHOPEE_SELLER_REAUTHORIZATION_REQUIRED');
    }
    const key = String(current.shopId);
    const pending = refreshes.get(key);
    if (pending) return pending;
    const task = (async () => {
      const lockKey = 'shopee.oauth.refresh.' + current.shopId;
      const lockToken = crypto.randomBytes(24).toString('hex');
      const lockDeadline = Date.now() + REFRESH_WAIT_MS;
      let acquired = false;

      while (!acquired && Date.now() < lockDeadline) {
        try {
          await prisma.systemConfig.create({
            data: {
              key: lockKey,
              value: JSON.stringify({ token: lockToken, expiresAt: Date.now() + REFRESH_LOCK_TTL_MS }),
              description: 'Shopee Seller distributed refresh-token lock.',
            },
          });
          acquired = true;
        } catch (error) {
          const existing = await prisma.systemConfig.findUnique({ where: { key: lockKey } });
          if (existing) {
            let expiresAt = 0;
            try { expiresAt = Number(JSON.parse(existing.value).expiresAt); } catch { expiresAt = 0; }
            if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) {
              const claimed = await prisma.systemConfig.updateMany({
                where: { key: lockKey, value: existing.value },
                data: {
                  value: JSON.stringify({ token: lockToken, expiresAt: Date.now() + REFRESH_LOCK_TTL_MS }),
                  description: 'Shopee Seller distributed refresh-token lock.',
                },
              });
              acquired = claimed.count === 1;
            }
          } else if (!(error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === 'P2002')) {
            throw new Error('SHOPEE_SELLER_REFRESH_LOCK_UNAVAILABLE');
          }
          if (!acquired) await new Promise((resolve) => setTimeout(resolve, REFRESH_POLL_MS));
        }
      }
      if (!acquired) throw new Error('SHOPEE_SELLER_REFRESH_BUSY');

      try {
        // Another server may have refreshed while this instance waited for the lock.
        const latest = await loadTokens();
        if (latest.accessTokenExpiresAt > Date.now() + 60_000) return latest;
        if (latest.refreshTokenExpiresAt <= Date.now() + 60_000) {
          throw new Error('SHOPEE_SELLER_REAUTHORIZATION_REQUIRED');
        }
        const payload = await postSigned(REFRESH_PATH, {
          refresh_token: latest.refreshToken,
          shop_id: latest.shopId,
        }, latest.refreshToken, latest.shopId);
        const accessToken = typeof payload.access_token === 'string' ? payload.access_token : '';
        const refreshToken = typeof payload.refresh_token === 'string' ? payload.refresh_token : '';
        const expiresIn = Number(payload.expire_in);
        if (!accessToken || !refreshToken || !Number.isFinite(expiresIn) || expiresIn <= 0) {
          throw new Error('SHOPEE_SELLER_REFRESH_TOKEN_INVALID');
        }
        return saveTokens({
          ...latest, accessToken, refreshToken,
          accessTokenExpiresAt: Date.now() + expiresIn * 1000,
          refreshTokenExpiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
        });
      } finally {
        await prisma.systemConfig.deleteMany({ where: { key: lockKey, value: JSON.stringify({ token: lockToken, expiresAt: Date.now() + REFRESH_LOCK_TTL_MS }) } }).catch(() => undefined);
        const held = await prisma.systemConfig.findUnique({ where: { key: lockKey } }).catch(() => null);
        if (held) {
          let owner = '';
          try { owner = JSON.parse(held.value).token || ''; } catch { owner = ''; }
          if (owner === lockToken) await prisma.systemConfig.deleteMany({ where: { key: lockKey, value: held.value } }).catch(() => undefined);
        }
      }
    })();
    refreshes.set(key, task);
    try { return await task; }
    finally { refreshes.delete(key); }
  },

  async status() {
    try {
      const tokens = await loadTokens();
      return {
        configured: true,
        connected: true,
        shopId: tokens.shopId,
        accessTokenExpiresAt: new Date(tokens.accessTokenExpiresAt).toISOString(),
        refreshTokenExpiresAt: new Date(tokens.refreshTokenExpiresAt).toISOString(),
      };
    } catch {
      return { configured: false, connected: false };
    }
  },
};
