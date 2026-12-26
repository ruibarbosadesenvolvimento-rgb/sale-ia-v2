import { createHmac } from 'crypto';
import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { affiliateNetworkSecurityService } from '../src/services/affiliateNetworkSecurityService';
import { shopeeSellerTokenService } from '../src/services/shopeeSellerTokenService';

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: { affiliateNetwork: { upsert: jest.fn() } },
}));
jest.mock('../src/services/affiliateNetworkSecurityService', () => ({
  affiliateNetworkSecurityService: {
    setCredentials: jest.fn(),
    getCredentials: jest.fn(),
  },
}));

describe('Shopee Seller encrypted token lifecycle', () => {
  const envNames = ['SHOPEE_PARTNER_ID', 'SHOPEE_PARTNER_KEY'];
  const previous = envNames.map((name) => process.env[name]);
  let stored: any;
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    process.env.SHOPEE_PARTNER_ID = '123456';
    process.env.SHOPEE_PARTNER_KEY = 'partner-secret-key';
    stored = null;
    (prisma.affiliateNetwork.upsert as jest.Mock).mockResolvedValue({
      id: 'network-1', credentialStatus: 'CONFIGURED',
    });
    (affiliateNetworkSecurityService.setCredentials as jest.Mock).mockImplementation(async (_id, value) => {
      stored = value;
      return { id: 'network-1', credentialStatus: 'CONFIGURED' };
    });
    (affiliateNetworkSecurityService.getCredentials as jest.Mock).mockImplementation(async () => {
      if (!stored) throw new Error('CREDENTIALS_NOT_CONFIGURED');
      return stored;
    });
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
    jest.clearAllMocks();
    envNames.forEach((name, index) => {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    });
  });

  it('stores tokens through the encrypted credential service and never returns them', async () => {
    const result = await shopeeSellerTokenService.configure({
      shopId: '987654', accessToken: 'access-token-secret', refreshToken: 'refresh-token-secret',
    });
    expect(affiliateNetworkSecurityService.setCredentials).toHaveBeenCalledWith('network-1', expect.objectContaining({
      shopId: 987654,
      accessToken: 'access-token-secret',
      refreshToken: 'refresh-token-secret',
    }));
    expect(result).toEqual(expect.objectContaining({ configured: true, shopId: 987654 }));
    expect(JSON.stringify(result)).not.toContain('access-token-secret');
    expect(JSON.stringify(result)).not.toContain('refresh-token-secret');
  });

  it('rotates both tokens with the documented public refresh signature and persists the new pair', async () => {
    stored = {
      shopId: 987654,
      accessToken: 'old-access-token',
      refreshToken: 'single-use-refresh-token',
      accessTokenExpiresAt: new Date(Date.now() - 60_000).toISOString(),
    };
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: 'new-access-token',
        refresh_token: 'new-refresh-token',
        expire_in: 14400,
        shop_id: 987654,
        request_id: 'refresh-request-1',
      }),
    } as any);

    const result = await shopeeSellerTokenService.getUsableCredentials();
    const [url, options] = fetchMock.mock.calls[0];
    const parsed = new URL(String(url));
    const timestamp = parsed.searchParams.get('timestamp') || '';
    const base = '123456/api/v2/auth/access_token/get' + timestamp;
    const expected = createHmac('sha256', 'partner-secret-key').update(base).digest('hex');
    expect(parsed.pathname).toBe('/api/v2/auth/access_token/get');
    expect(parsed.searchParams.get('sign')).toBe(expected);
    expect(JSON.parse(String((options as RequestInit).body))).toEqual({
      partner_id: 123456, shop_id: 987654, refresh_token: 'single-use-refresh-token',
    });
    expect(affiliateNetworkSecurityService.setCredentials).toHaveBeenCalledWith('network-1', expect.objectContaining({
      accessToken: 'new-access-token', refreshToken: 'new-refresh-token',
    }));
    expect(result).toEqual({ shopId: 987654, accessToken: 'new-access-token' });
  });

  it('does not call Shopee while the access token is still valid', async () => {
    stored = {
      shopId: 987654,
      accessToken: 'valid-access-token',
      refreshToken: 'refresh-token-secret',
      accessTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    };
    await expect(shopeeSellerTokenService.getUsableCredentials()).resolves.toEqual({
      shopId: 987654, accessToken: 'valid-access-token',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
