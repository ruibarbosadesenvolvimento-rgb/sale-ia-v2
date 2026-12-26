import axios from 'axios';
import { KiwifyAPI } from '../src/modules/afiliados-ia/integrations/kiwify.api';

jest.mock('axios', () => ({
  __esModule: true,
  default: { get: jest.fn() }
}));

const mockedGet = axios.get as jest.Mock;

describe('KiwifyAPI', () => {
  const originalToken = process.env.KIWIFY_ACCESS_TOKEN;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.KIWIFY_ACCESS_TOKEN = 'test-token';
  });

  afterAll(() => {
    if (originalToken === undefined) delete process.env.KIWIFY_ACCESS_TOKEN;
    else process.env.KIWIFY_ACCESS_TOKEN = originalToken;
  });

  it('normalizes a valid provider product and sends the configured token', async () => {
    mockedGet.mockResolvedValue({
      data: {
        data: [{
          id: 123,
          name: 'Curso de Marketing',
          price: '97.50',
          commission_percentage: '50',
          temperature: '80',
          affiliate_link: 'https://example.test/affiliate'
        }]
      }
    });

    const products = await new KiwifyAPI().buscarProdutosAfiliados();

    expect(mockedGet).toHaveBeenCalledWith(
      'https://api.kiwify.com.br/v1/affiliates/products',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
        timeout: 15000
      })
    );
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({
      plataforma: 'kiwify',
      produtoIdExterno: '123',
      nome: 'Curso de Marketing',
      preco: 97.5,
      comissaoPercentual: 50,
      temperatura: 80,
      categoria: 'tecnologia'
    });
  });

  it('does not fabricate IDs or accept invalid price and commission values', async () => {
    mockedGet.mockResolvedValue({
      data: [
        { name: 'Sem ID', price: 99, commission_percentage: 50 },
        { id: 'bad-price', name: 'Preço inválido', price: 'NaN', commission_percentage: 50 },
        { id: 'bad-commission', name: 'Comissão inválida', price: 99, commission_percentage: 150 },
        { id: 'valid', name: 'Produto válido', price: 99, commission_percentage: 50 }
      ]
    });

    const products = await new KiwifyAPI().buscarProdutosAfiliados();

    expect(products.map(product => product.produtoIdExterno)).toEqual(['valid']);
  });

  it('returns an empty list for an unsupported response shape', async () => {
    mockedGet.mockResolvedValue({ data: { message: 'unexpected response' } });

    await expect(new KiwifyAPI().buscarProdutosAfiliados()).resolves.toEqual([]);
  });

  it('does not call the provider without an access token', async () => {
    delete process.env.KIWIFY_ACCESS_TOKEN;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(new KiwifyAPI().buscarProdutosAfiliados()).resolves.toEqual([]);
    expect(mockedGet).not.toHaveBeenCalled();

    warn.mockRestore();
  });

  it('returns an empty list when the provider request fails', async () => {
    mockedGet.mockRejectedValue({ response: { status: 503 }, code: 'SERVICE_UNAVAILABLE' });
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(new KiwifyAPI().buscarProdutosAfiliados()).resolves.toEqual([]);
    expect(error).toHaveBeenCalledWith('[Kiwify] Falha ao consultar API:', {
      status: 503,
      code: 'SERVICE_UNAVAILABLE'
    });

    error.mockRestore();
  });
});
