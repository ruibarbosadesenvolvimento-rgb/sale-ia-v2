import { createHmac } from 'crypto';

const mockStored: { value?: any } = {};
const mockState = new Map<string, string>();
jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    affiliateNetwork: {
      upsert: jest.fn().mockResolvedValue({ id: 'shopee-network-id' }),
    },
    systemConfig: {
      create: jest.fn(async ({ data }: any) => { mockState.set(data.key, data.value); return data; }),
      findUnique: jest.fn(async ({ where }: any) => mockState.has(where.key) ? { key: where.key, value: mockState.get(where.key) } : null),
      findMany: jest.fn(async () => Array.from(mockState.entries()).map(([key, value]) => ({ key, value }))),
      updateMany: jest.fn(async ({ where, data }: any) => {
        if (mockState.get(where.key) !== where.value) return { count: 0 };
        mockState.set(where.key, data.value); return { count: 1 };
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        if (mockState.get(where.key) !== where.value) return { count: 0 };
        mockState.delete(where.key); return { count: 1 };
      }),
    },
  },
}));
jest.mock('../src/services/affiliateNetworkSecurityService', () => ({
  affiliateNetworkSecurityService: {
    setCredentials: jest.fn(async (_id: string, value: unknown) => { mockStored.value = value; }),
    getCredentials: jest.fn(async () => {
      if (!mockStored.value) throw new Error('CREDENTIALS_NOT_CONFIGURED');
      return mockStored.value;
    }),
  },
}));

import { shopeeSellerAuthService } from '../src/modules/mercadoLivre/services/shopeeSellerAuthService';

describe('Shopee Seller OAuth and token rotation', () => {
  const names = ['SHOPEE_PARTNER_ID', 'SHOPEE_PARTNER_KEY', 'SHOPEE_SELLER_REDIRECT_URI'] as const;
  const previous = names.map((name) => process.env[name]);
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    mockStored.value = undefined;
    mockState.clear();
    process.env.SHOPEE_PARTNER_ID = '123456';
    process.env.SHOPEE_PARTNER_KEY = 'partner-secret-key';
    process.env.SHOPEE_SELLER_REDIRECT_URI = 'https://example.com/api/mercadolivre/dropshipping/shopee-seller/oauth/callback';
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
    names.forEach((name, index) => {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    });
  });

  it('creates a signed authorization URL and exchanges a valid one-time state for encrypted credentials', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: 'access-1', refresh_token: 'refresh-1', expire_in: 14400 }),
    } as any);
    const authorizationUrl = new URL(await shopeeSellerAuthService.createAuthorizationUrl());
    const timestamp = authorizationUrl.searchParams.get('timestamp') || '';
    const signature = createHmac('sha256', 'partner-secret-key')
      .update('123456/api/v2/shop/auth_partner' + timestamp).digest('hex');
    expect(authorizationUrl.searchParams.get('sign')).toBe(signature);
    const redirect = new URL(authorizationUrl.searchParams.get('redirect') || '');
    const state = redirect.searchParams.get('state') || '';

    await expect(shopeeSellerAuthService.completeAuthorization('oauth-code-123456', 987654, state))
      .resolves.toEqual({ shopId: 987654, connected: true });
    expect(mockStored.value).toMatchObject({
      partnerId: 123456, partnerKey: 'partner-secret-key', shopId: 987654,
      accessToken: 'access-1', refreshToken: 'refresh-1',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(shopeeSellerAuthService.completeAuthorization('oauth-code-123456', 987654, state))
      .rejects.toThrow('SHOPEE_SELLER_OAUTH_INVALID_STATE');
  });

  it('rotates and persists both tokens when the access token is near expiry', async () => {
    mockStored.value = {
      partnerId: 123456, partnerKey: 'partner-secret-key', shopId: 987654,
      accessToken: 'old-access', refreshToken: 'old-refresh',
      accessTokenExpiresAt: Date.now() - 1000,
      refreshTokenExpiresAt: Date.now() + 10 * 24 * 60 * 60 * 1000,
    };
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: 'new-access', refresh_token: 'new-refresh', expire_in: 14400 }),
    } as any);

    const result = await shopeeSellerAuthService.getValidTokens();
    expect(result.accessToken).toBe('new-access');
    expect(result.refreshToken).toBe('new-refresh');
    expect(mockStored.value.accessToken).toBe('new-access');
    expect(mockStored.value.refreshToken).toBe('new-refresh');
    expect(Array.from(mockState.keys()).some((key) => key.startsWith('shopee.oauth.refresh.'))).toBe(false);
    const [requestUrl] = fetchMock.mock.calls[0];
    expect(new URL(String(requestUrl)).pathname).toBe('/api/v2/auth/access_token/get');
  });

  it('requires reauthorization after refresh token expiry without calling Shopee', async () => {
    mockStored.value = {
      partnerId: 123456, partnerKey: 'partner-secret-key', shopId: 987654,
      accessToken: 'old-access', refreshToken: 'expired-refresh',
      accessTokenExpiresAt: Date.now() - 1000,
      refreshTokenExpiresAt: Date.now() - 1000,
    };
    await expect(shopeeSellerAuthService.getValidTokens()).rejects.toThrow('SHOPEE_SELLER_REAUTHORIZATION_REQUIRED');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
