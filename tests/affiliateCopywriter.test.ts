const mockPrisma: any = {
  afiliadoProduto: { findUnique: jest.fn() },
  afiliadoCopy: { create: jest.fn() },
};

jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({ prisma: mockPrisma }));

import { CopywriterService } from '../src/modules/afiliados-ia/services/copywriter.service';

describe('affiliate copywriter factual safety', () => {
  const service = new CopywriterService();

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.afiliadoProduto.findUnique.mockResolvedValue({
      id: 'product-1',
      nome: 'Produto cadastrado',
      categoria: 'casa',
      linkAfiliado: 'https://shop.example/products/1',
    });
    mockPrisma.afiliadoCopy.create.mockImplementation(async ({ data }: any) => ({ id: 'copy-1', ...data }));
  });

  it('generates only neutral claims from the stored product name and affiliate link', async () => {
    const copies = await service.gerarCopies('product-1', 3);

    expect(copies).toHaveLength(3);
    expect(mockPrisma.afiliadoCopy.create).toHaveBeenCalledTimes(3);
    for (const call of mockPrisma.afiliadoCopy.create.mock.calls) {
      const content = call[0].data.conteudo;
      expect(content).toContain('Produto cadastrado');
      expect(content).toContain('https://shop.example/products/1');
      expect(content).not.toMatch(/milhares|garantia|5 estrelas|frete grátis|estoque acaba|vendidos|24h/i);
    }
  });

  it.each([0, -1, 1.5, 11, Number.NaN])('rejects invalid batch size %s before database writes', async quantidade => {
    await expect(service.gerarCopies('product-1', quantidade)).rejects.toThrow('entre 1 e 10');
    expect(mockPrisma.afiliadoProduto.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.afiliadoCopy.create).not.toHaveBeenCalled();
  });

  it('rejects a missing product', async () => {
    mockPrisma.afiliadoProduto.findUnique.mockResolvedValue(null);
    await expect(service.gerarCopies('missing')).rejects.toThrow('Produto nao encontrado');
    expect(mockPrisma.afiliadoCopy.create).not.toHaveBeenCalled();
  });
});
