import { createHmac } from 'crypto';
import { prisma } from '../modules/mercadoLivre/lib/prisma';
import { affiliateNetworkSecurityService } from './affiliateNetworkSecurityService';

const BASE_URL = 'https://partner.shopeemobile.com';
const REFRESH_PATH = '/api/v2/auth/access_token/get';
const NETWORK_SLUG = 'shopee-seller';

type StoredShopeeTokens = {
  shopId: number;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
};

type ShopeeTokenResponse = {
  access_token?: unknown;
  refresh_token?: unknown;
  expire_in?: unknown;
  shop_id?: unknown;
  error?: unknown;
  request_id?: unknown;
};

const refreshLocks = new Map<string, Promise<StoredShopeeTokens>>();

function positiveInteger(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function partnerConfiguration() {
  const partnerId = positiveInteger(process.env.SHOPEE_PARTNER_ID);
  const partnerKey = String(process.env.SHOPEE_PARTNER_KEY || '').trim();
  if (!partnerId || partnerKey.length < 8) throw new Error('SHOPEE_SELLER_PARTNER_NOT_CONFIGURED');
  return { partnerId, partnerKey };
}

function validateStoredTokens(value: unknown): StoredShopeeTokens {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('SHOPEE_SELLER_TOKENS_INVALID');
  const data = value as Record<string, unknown>;
  const shopId = positiveInteger(data.shopId);
  if (!shopId || typeof data.accessToken !== 'string' || data.accessToken.length < 8 ||
      typeof data.refreshToken !== 'string' || data.refreshToken.length < 8 ||
      typeof data.accessTokenExpiresAt !== 'string' || !Number.isFinite(Date.parse(data.accessTokenExpiresAt))) {
    throw new Error('SHOPEE_SELLER_TOKENS_INVALID');
  }
  return {
    shopId,
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    accessTokenExpiresAt: data.accessTokenExpiresAt,
  };
}

async function getNetwork() {
  return prisma.affiliateNetwork.upsert({
    where: { slug: NETWORK_SLUG },
    create: {
      name: 'Shopee Seller Open API',
      slug: NETWORK_SLUG,
      type: 'MARKETPLACE_SELLER',
      baseUrl: BASE_URL,
      apiBaseUrl: BASE_URL,
      status: 'CONFIGURED',
      credentialStatus: 'NOT_CONFIGURED',
      active: true,
    },
    update: {},
  });
}

async function refreshTokens(networkId: string, current: StoredShopeeTokens): Promise<StoredShopeeTokens> {
  const { partnerId, partnerKey } = partnerConfiguration();
  const timestamp = Math.floor(Date.now() / 1000);
  const baseString = String(partnerId) + REFRESH_PATH + String(timestamp);
  const sign = createHmac('sha256', partnerKey).update(baseString).digest('hex');
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${REFRESH_PATH}?partner_id=${partnerId}&timestamp=${timestamp}&sign=${sign}`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        partner_id: partnerId,
        shop_id: current.shopId,
        refresh_token: current.refreshToken,
      }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('SHOPEE_SELLER_REFRESH_NETWORK_ERROR');
  }
  if (!response.ok) {
    throw new Error(response.status === 429 ? 'SHOPEE_SELLER_RATE_LIMITED' :
      response.status === 401 || response.status === 403 ? 'SHOPEE_SELLER_AUTHORIZATION_FAILED' :
      'SHOPEE_SELLER_REFRESH_UNAVAILABLE');
  }

  let payload: ShopeeTokenResponse;
  try { payload = await response.json() as ShopeeTokenResponse; }
  catch { throw new Error('SHOPEE_SELLER_REFRESH_INVALID_RESPONSE'); }

  const expiresIn = positiveInteger(payload?.expire_in);
  if (payload?.error || typeof payload?.access_token !== 'string' || payload.access_token.length < 8 ||
      typeof payload?.refresh_token !== 'string' || payload.refresh_token.length < 8 ||
      !expiresIn || (payload.shop_id !== undefined && positiveInteger(payload.shop_id) !== current.shopId)) {
    const error = new Error('SHOPEE_SELLER_REFRESH_REJECTED');
    Object.assign(error, { requestId: typeof payload?.request_id === 'string' ? payload.request_id.slice(0, 160) : undefined });
    throw error;
  }

  const next: StoredShopeeTokens = {
    shopId: current.shopId,
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    accessTokenExpiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
  };
  await affiliateNetworkSecurityService.setCredentials(networkId, next);
  return next;
}

export const shopeeSellerTokenService = {
  async configure(input: { shopId: unknown; accessToken: unknown; refreshToken: unknown }) {
    partnerConfiguration();
    const shopId = positiveInteger(input.shopId);
    if (!shopId || typeof input.accessToken !== 'string' || input.accessToken.trim().length < 8 ||
        typeof input.refreshToken !== 'string' || input.refreshToken.trim().length < 8) {
      throw new Error('SHOPEE_SELLER_TOKENS_INVALID');
    }
    const network = await getNetwork();
    const tokens: StoredShopeeTokens = {
      shopId,
      accessToken: input.accessToken.trim(),
      refreshToken: input.refreshToken.trim(),
      accessTokenExpiresAt: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
    };
    await affiliateNetworkSecurityService.setCredentials(network.id, tokens);
    return { configured: true, shopId, accessTokenExpiresAt: tokens.accessTokenExpiresAt };
  },

  async getUsableCredentials(): Promise<{ shopId: number; accessToken: string }> {
    partnerConfiguration();
    const network = await getNetwork();
    let current: StoredShopeeTokens;
    try {
      current = validateStoredTokens(await affiliateNetworkSecurityService.getCredentials(network.id));
    } catch (error) {
      if (error instanceof Error && error.message === 'CREDENTIALS_NOT_CONFIGURED') {
        throw new Error('SHOPEE_SELLER_NOT_CONFIGURED');
      }
      throw error;
    }
    if (Date.parse(current.accessTokenExpiresAt) > Date.now() + 5 * 60 * 1000) {
      return { shopId: current.shopId, accessToken: current.accessToken };
    }

    const existing = refreshLocks.get(network.id);
    if (existing) {
      const refreshed = await existing;
      return { shopId: refreshed.shopId, accessToken: refreshed.accessToken };
    }
    const operation = refreshTokens(network.id, current);
    refreshLocks.set(network.id, operation);
    try {
      const refreshed = await operation;
      return { shopId: refreshed.shopId, accessToken: refreshed.accessToken };
    } finally {
      if (refreshLocks.get(network.id) === operation) refreshLocks.delete(network.id);
    }
  },

  async status() {
    const network = await getNetwork();
    return {
      configured: network.credentialStatus === 'CONFIGURED',
      credentialStatus: network.credentialStatus,
      storage: 'ENCRYPTED',
      refresh: 'AUTOMATIC_BEFORE_ACCESS_TOKEN_EXPIRY',
    };
  },
};
