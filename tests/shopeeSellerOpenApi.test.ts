import { createHmac } from 'crypto';
import { ShopeeSellerOpenApi } from '../src/modules/mercadoLivre/services/shopeeSellerOpenApi';

describe('Shopee Seller Open API read-only adapter', () => {
  const names = ['SHOPEE_PARTNER_ID', 'SHOPEE_PARTNER_KEY', 'SHOPEE_SHOP_ID', 'SHOPEE_ACCESS_TOKEN'] as const;
  const previous = names.map((name) => process.env[name]);
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    process.env.SHOPEE_PARTNER_ID = '123456';
    process.env.SHOPEE_PARTNER_KEY = 'partner-secret-key';
    process.env.SHOPEE_SHOP_ID = '987654';
    process.env.SHOPEE_ACCESS_TOKEN = 'access-token-for-tests';
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
    names.forEach((name, index) => {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    });
  });

  it('signs read-only requests with the Shopee V2 HMAC-SHA256 base string', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ request_id: 'request-1', response: { shop_name: 'Loja de Teste' } }),
    } as any);

    const result = await new ShopeeSellerOpenApi().getShopInfo();
    const [url] = fetchMock.mock.calls[0];
    const parsed = new URL(String(url));
    const timestamp = parsed.searchParams.get('timestamp') || '';
    const baseString = '123456/api/v2/shop/get_shop_info' + timestamp + 'access-token-for-tests987654';
    const expected = createHmac('sha256', 'partner-secret-key').update(baseString).digest('hex');

    expect(parsed.origin).toBe('https://partner.shopeemobile.com');
    expect(parsed.searchParams.get('partner_id')).toBe('123456');
    expect(parsed.searchParams.get('shop_id')).toBe('987654');
    expect(parsed.searchParams.get('sign')).toBe(expected);
    expect(result).toEqual({ requestId: 'request-1', response: { shop_name: 'Loja de Teste' } });
  });

  it('uses the encrypted token source instead of legacy environment tokens', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ response: { shop_name: 'Loja com token persistido' } }),
    } as any);
    const api = new ShopeeSellerOpenApi(async () => ({
      shopId: 555777,
      accessToken: 'persisted-access-token',
    }));
    await api.getShopInfo();
    const [url] = fetchMock.mock.calls[0];
    const parsed = new URL(String(url));
    const timestamp = parsed.searchParams.get('timestamp') || '';
    const base = '123456/api/v2/shop/get_shop_info' + timestamp + 'persisted-access-token555777';
    const expected = createHmac('sha256', 'partner-secret-key').update(base).digest('hex');
    expect(parsed.searchParams.get('shop_id')).toBe('555777');
    expect(parsed.searchParams.get('access_token')).toBe('persisted-access-token');
    expect(parsed.searchParams.get('sign')).toBe(expected);
  });

  it('validates item IDs and sends only the documented read-only item lookup', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ response: { item_list: [{ item_id: 123 }] } }),
    } as any);

    const result = await new ShopeeSellerOpenApi().getItemBaseInfo([123, '456']);
    const [url] = fetchMock.mock.calls[0];
    const parsed = new URL(String(url));
    expect(parsed.pathname).toBe('/api/v2/product/get_item_base_info');
    expect(parsed.searchParams.get('item_id_list')).toBe('123,456');
    expect(result.response).toEqual({ item_list: [{ item_id: 123 }] });
    await expect(new ShopeeSellerOpenApi().getItemBaseInfo([])).rejects.toThrow('SHOPEE_SELLER_ITEM_IDS_INVALID');
    await expect(new ShopeeSellerOpenApi().getItemBaseInfo([0])).rejects.toThrow('SHOPEE_SELLER_ITEM_IDS_INVALID');
  });

  it('fails closed without credentials and handles rate limiting', async () => {
    delete process.env.SHOPEE_PARTNER_KEY;
    await expect(new ShopeeSellerOpenApi().getShopInfo()).rejects.toThrow('SHOPEE_SELLER_NOT_CONFIGURED');
    expect(fetchMock).not.toHaveBeenCalled();

    process.env.SHOPEE_PARTNER_KEY = 'partner-secret-key';
    fetchMock.mockResolvedValue({ ok: false, status: 429 } as any);
    await expect(new ShopeeSellerOpenApi().getShopInfo()).rejects.toThrow('SHOPEE_SELLER_RATE_LIMITED');
  });
  it('preserves the Shopee request ID on API-level rejections without leaking provider messages', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ error: 'invalid_access_token', message: 'private provider detail', request_id: 'req-safe-123' }),
    } as any);
    let caught: any;
    try {
      await new ShopeeSellerOpenApi().getShopInfo();
    } catch (error) {
      caught = error;
    }
    expect(caught.message).toBe('SHOPEE_SELLER_API_REJECTED');
    expect(caught.requestId).toBe('req-safe-123');
    expect(caught.message).not.toContain('private provider detail');
  });

});
