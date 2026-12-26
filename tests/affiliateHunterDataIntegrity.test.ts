jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    product: { findMany: jest.fn() },
    afiliadoProduto: { findFirst: jest.fn(), create: jest.fn() },
  },
}));
jest.mock('../src/modules/afiliados-ia/integrations/kiwify.api', () => ({
  KiwifyAPI: jest.fn().mockImplementation(() => ({ buscarProdutosAfiliados: jest.fn() })),
}));
jest.mock('../src/modules/afiliados-ia/integrations/braip.api', () => ({
  BraipAPI: jest.fn().mockImplementation(() => ({ buscarProdutosCampeoes: jest.fn() })),
}));
jest.mock('../src/modules/afiliados-ia/integrations/clickbank.api', () => ({
  ClickbankAPI: jest.fn().mockImplementation(() => ({ buscarProdutosCampeoesInternacionais: jest.fn() })),
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { KiwifyAPI } from '../src/modules/afiliados-ia/integrations/kiwify.api';
import { BraipAPI } from '../src/modules/afiliados-ia/integrations/braip.api';
import { ClickbankAPI } from '../src/modules/afiliados-ia/integrations/clickbank.api';
import { HunterService } from '../src/modules/afiliados-ia/services/hunter.service';

const kiwifyProvider = (KiwifyAPI as jest.Mock).mock.results[0].value;
const braipProvider = (BraipAPI as jest.Mock).mock.results[0].value;
const clickbankProvider = (ClickbankAPI as jest.Mock).mock.results[0].value;

describe('Affiliate Hunter data integrity', () => {
  let service: HunterService;
  let kiwify: any;
  let braip: any;
  let clickbank: any;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new HunterService();
    kiwify = kiwifyProvider;
    braip = braipProvider;
    clickbank = clickbankProvider;
    (prisma.afiliadoProduto.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.afiliadoProduto.create as jest.Mock).mockImplementation(async ({ data }: any) => ({ id: data.produtoIdExterno, ...data }));
  });

  it('does not turn own inventory into affiliate products with invented commissions', async () => {
    kiwify.buscarProdutosAfiliados.mockResolvedValue([]);
    braip.buscarProdutosCampeoes.mockResolvedValue([]);
    clickbank.buscarProdutosCampeoesInternacionais.mockResolvedValue([]);

    await expect(service.executarBusca([])).resolves.toEqual([]);
    expect(prisma.product.findMany).not.toHaveBeenCalled();
    expect(prisma.afiliadoProduto.create).not.toHaveBeenCalled();
  });

  it('saves only products with real HTTPS affiliate links and valid commission data', async () => {
    kiwify.buscarProdutosAfiliados.mockResolvedValue([
      { plataforma: 'kiwify', produtoIdExterno: 'valid-1', nome: 'Curso', preco: 100, comissaoPercentual: 40, linkAfiliado: 'https://kiwify.example/aff/1' },
      { plataforma: 'kiwify', produtoIdExterno: 'no-link', nome: 'Sem link', preco: 100, comissaoPercentual: 40, linkAfiliado: '' },
      { plataforma: 'kiwify', produtoIdExterno: 'fake-rate', nome: 'Comissão inválida', preco: 100, comissaoPercentual: 140, linkAfiliado: 'https://kiwify.example/aff/2' },
      { plataforma: 'kiwify', produtoIdExterno: 'http-link', nome: 'Link inseguro', preco: 100, comissaoPercentual: 40, linkAfiliado: 'http://kiwify.example/aff/3' },
    ]);
    braip.buscarProdutosCampeoes.mockResolvedValue([]);
    clickbank.buscarProdutosCampeoesInternacionais.mockResolvedValue([]);

    const result = await service.executarBusca([]);

    expect(result).toHaveLength(1);
    expect(prisma.afiliadoProduto.create).toHaveBeenCalledTimes(1);
    expect(prisma.afiliadoProduto.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ produtoIdExterno: 'valid-1', comissaoPercentual: 40 }),
    }));
  });

  it('continues with available networks when one provider fails', async () => {
    kiwify.buscarProdutosAfiliados.mockRejectedValue(new Error('provider unavailable'));
    braip.buscarProdutosCampeoes.mockResolvedValue([
      { plataforma: 'braip', produtoIdExterno: 'braip-1', nome: 'Produto', preco: 120, comissaoPercentual: 45, linkAfiliado: 'https://braip.example/aff/1' },
    ]);
    clickbank.buscarProdutosCampeoesInternacionais.mockResolvedValue([]);

    const result = await service.executarBusca([]);

    expect(result).toHaveLength(1);
    expect(result[0].produtoIdExterno).toBe('braip-1');
  });
});
