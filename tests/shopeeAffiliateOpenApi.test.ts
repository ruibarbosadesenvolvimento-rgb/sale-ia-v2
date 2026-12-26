import { createHash } from 'crypto';
import { ShopeeAffiliateOpenApi } from '../src/services/shopeeAffiliateOpenApi';

describe('Shopee Affiliate Open API adapter', () => {
  const previousAppId = process.env.SHOPEE_AFFILIATE_APP_ID;
  const previousSecret = process.env.SHOPEE_AFFILIATE_SECRET;
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    process.env.SHOPEE_AFFILIATE_APP_ID = '123456';
    process.env.SHOPEE_AFFILIATE_SECRET = 'test-shopee-secret';
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
    if (previousAppId === undefined) delete process.env.SHOPEE_AFFILIATE_APP_ID;
    else process.env.SHOPEE_AFFILIATE_APP_ID = previousAppId;
    if (previousSecret === undefined) delete process.env.SHOPEE_AFFILIATE_SECRET;
    else process.env.SHOPEE_AFFILIATE_SECRET = previousSecret;
  });

  it('signs the exact GraphQL body and normalizes real offers without fabricating fields', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: { productOfferV2: {
          nodes: [
            {
              itemId: 987, productName: 'Organizador de cozinha',
              productLink: 'https://shopee.com.br/product/1/987',
              offerLink: 'https://shope.ee/abc123', imageUrl: 'https://cf.shopee.com.br/image.jpg',
              priceMin: '39.90', priceMax: '49.90', sales: 120, ratingStar: '4.8',
              commissionRate: '0.0850', sellerCommissionRate: '0.0200',
              shopeeCommissionRate: '0.0650', commission: '3.39', shopId: 1, shopName: 'Loja Teste',
            },
            { itemId: 988, productName: 'Sem preço', offerLink: 'https://shope.ee/no-price', commissionRate: '0.05' },
          ],
          pageInfo: { page: 1, limit: 20, hasNextPage: true },
        } },
      }),
    } as any);

    const result = await new ShopeeAffiliateOpenApi().searchOffers({ keyword: 'organizador', page: 1, limit: 20 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://open-api.affiliate.shopee.com.br/graphql');
    const body = String(options.body);
    const timestamp = String(options.headers.Authorization).match(/Timestamp=(\d+)/)?.[1];
    const signature = createHash('sha256')
      .update('123456' + timestamp + body + 'test-shopee-secret').digest('hex');
    expect(options.headers.Authorization).toContain('Credential=123456');
    expect(options.headers.Authorization).toContain('Signature=' + signature);
    expect(result).toMatchObject({
      hasNextPage: true,
      offers: [{
        externalId: '987',
        name: 'Organizador de cozinha',
        priceMin: 39.9,
        priceMax: 49.9,
        commissionRatePct: 8.5,
        sellerCommissionRatePct: 2,
        shopeeCommissionRatePct: 6.5,
        offerLink: 'https://shope.ee/abc123',
      }],
    });
    expect(result.offers[0]).not.toHaveProperty('salesForecast');
    expect(result.warnings).toHaveLength(1);
    expect(result.discardedCount).toBe(1);
  });

  it('fails closed when credentials are missing', async () => {
    delete process.env.SHOPEE_AFFILIATE_APP_ID;
    delete process.env.SHOPEE_AFFILIATE_SECRET;
    await expect(new ShopeeAffiliateOpenApi().searchOffers()).rejects.toThrow('SHOPEE_AFFILIATE_NOT_CONFIGURED');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns a clear error for invalid signatures and provider limits', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ errors: [{ extensions: { code: '10020' } }] }),
    } as any);
    await expect(new ShopeeAffiliateOpenApi().searchOffers()).rejects.toThrow('SHOPEE_AFFILIATE_INVALID_CREDENTIALS');

    fetchMock.mockResolvedValueOnce({ ok: false, status: 429 } as any);
    await expect(new ShopeeAffiliateOpenApi().searchOffers()).rejects.toThrow('SHOPEE_AFFILIATE_RATE_LIMITED');
  });
});
