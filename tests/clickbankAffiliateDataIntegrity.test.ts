jest.mock('axios', () => ({ get: jest.fn() }));

import axios from 'axios';
import { ClickbankAPI } from '../src/modules/afiliados-ia/integrations/clickbank.api';

describe('ClickBank affiliate product integrity', () => {
  const original = {
    dev: process.env.CLICKBANK_DEV_KEY,
    key: process.env.CLICKBANK_AFFILIATE_KEY,
    nickname: process.env.CLICKBANK_AFFILIATE_NICKNAME,
  };

  afterEach(() => {
    if (original.dev === undefined) delete process.env.CLICKBANK_DEV_KEY; else process.env.CLICKBANK_DEV_KEY = original.dev;
    if (original.key === undefined) delete process.env.CLICKBANK_AFFILIATE_KEY; else process.env.CLICKBANK_AFFILIATE_KEY = original.key;
    if (original.nickname === undefined) delete process.env.CLICKBANK_AFFILIATE_NICKNAME; else process.env.CLICKBANK_AFFILIATE_NICKNAME = original.nickname;
    jest.clearAllMocks();
  });

  it('uses the affiliate nickname, never the API key, and stores only a real BRL product price', async () => {
    process.env.CLICKBANK_DEV_KEY = 'developer-secret';
    process.env.CLICKBANK_AFFILIATE_KEY = 'affiliate-api-secret';
    process.env.CLICKBANK_AFFILIATE_NICKNAME = 'rui-affiliate';
    (axios.get as jest.Mock).mockResolvedValue({ data: [
      { vendor: 'vendor-one', name: 'Produto de Saúde', category: 'Health', price: 120, currency: 'BRL', commissionPercentage: 60, popularityRank: 10, averageEarningsPerSale: 80 },
      { vendor: 'vendor-two', name: 'Produto em USD', category: 'Health', price: 80, currency: 'USD', commissionPercentage: 60, popularityRank: 10, averageEarningsPerSale: 80 },
    ] });

    const products = await new ClickbankAPI().buscarProdutosCampeoesInternacionais();

    expect(products).toHaveLength(1);
    expect(products[0].preco).toBe(120);
    expect(products[0].linkAfiliado).toBe('https://rui-affiliate.vendor-one.hop.clickbank.net/');
    expect(products[0].linkAfiliado).not.toContain('affiliate-api-secret');
  });

  it('does not query ClickBank without the public affiliate nickname', async () => {
    process.env.CLICKBANK_DEV_KEY = 'developer-secret';
    process.env.CLICKBANK_AFFILIATE_KEY = 'affiliate-api-secret';
    delete process.env.CLICKBANK_AFFILIATE_NICKNAME;

    const products = await new ClickbankAPI().buscarProdutosCampeoesInternacionais();

    expect(products).toEqual([]);
    expect(axios.get).not.toHaveBeenCalled();
  });
});
