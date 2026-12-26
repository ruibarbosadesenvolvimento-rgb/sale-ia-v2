jest.mock('../src/modules/mercadoLivre/lib/prisma', () => {
  const client: any = {
    affiliateProduct: { findUnique: jest.fn(), findMany: jest.fn() },
    afiliadoProduto: { findUnique: jest.fn() },
    affiliateCopy: { create: jest.fn() },
    affiliateCreative: { create: jest.fn() },
  };
  client.$transaction = jest.fn((callback: any) => callback(client));
  return { prisma: client };
});
jest.mock('../src/services/ai/aiProviderManager', () => ({
  aiProviderManager: { getAvailableProviders: jest.fn(), generateWithMetadata: jest.fn() },
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { aiProviderManager } from '../src/services/ai/aiProviderManager';
import { generateAffiliateContent } from '../src/services/contentFactory/affiliateContentGenerator.service';
import { ContentGeneratorService } from '../src/services/contentFactory/contentGenerator.service';
import { parseAIJsonObject, sanitizeGeneratedHtml } from '../src/services/contentFactory/aiContentSafety';

describe('Content Factory real AI generation', () => {
  const originalOpenAI = process.env.OPENAI_API_KEY;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.OPENAI_API_KEY;
    (aiProviderManager.getAvailableProviders as jest.Mock).mockReturnValue([
      { name: 'gemini', available: true, model: 'gemini-3.8-flash' },
    ]);
    (prisma.affiliateProduct.findUnique as jest.Mock).mockResolvedValue({
      id: 'affiliate-1', name: 'Produto Exemplo', category: 'Casa', description: 'Descrição fornecida pelo catálogo.',
      affiliateUrl: 'https://affiliate.example.test/item',
    });
    (prisma.afiliadoProduto.findUnique as jest.Mock).mockResolvedValue({
      id: 'afiliado-1', nome: 'Produto Exemplo', plataforma: 'Kiwify', categoria: 'Casa',
      preco: 99, comissaoPercentual: 35, linkAfiliado: 'https://affiliate.example.test/item',
    });
    (prisma.affiliateCopy.create as jest.Mock).mockResolvedValue({ id: 'copy-1' });
    (prisma.affiliateCreative.create as jest.Mock).mockResolvedValue({ id: 'creative-1' });
  });

  afterAll(() => {
    if (originalOpenAI === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalOpenAI;
  });

  it('generates affiliate assets through the central provider and persists only real output', async () => {
    (aiProviderManager.generateWithMetadata as jest.Mock).mockResolvedValue({
      text: JSON.stringify({
        videoPrompt4K: 'Cinematic product demonstration, neutral background.',
        elevenLabsScript: 'Conheça o produto e consulte os detalhes da oferta.',
        instagramCaption: 'Veja os detalhes e compare antes de decidir. #produto',
      }),
      provider: 'gemini', model: 'gemini-3.8-flash', fallback: true,
    });

    const result = await generateAffiliateContent('affiliate-1');

    expect(aiProviderManager.generateWithMetadata).toHaveBeenCalledWith(expect.objectContaining({ jsonMode: true }));
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      copyId: 'copy-1', creativeId: 'creative-1', affiliateLink: 'https://affiliate.example.test/item',
      provider: 'gemini', fallback: true,
    });
    expect(prisma.affiliateCopy.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'ATIVO', canal: 'instagram' }),
    }));
  });

  it('does not create simulated content when no provider returns a response', async () => {
    (aiProviderManager.generateWithMetadata as jest.Mock).mockResolvedValue(null);

    await expect(generateAffiliateContent('affiliate-1')).rejects.toThrow('AI_PROVIDER_GENERATION_FAILED');

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('requires a real HTTPS affiliate URL before generating promotional content', async () => {
    (prisma.affiliateProduct.findUnique as jest.Mock).mockResolvedValue({
      id: 'affiliate-1', name: 'Produto Exemplo', category: 'Casa', description: 'Descrição', affiliateUrl: '',
    });

    await expect(generateAffiliateContent('affiliate-1')).rejects.toThrow('AFFILIATE_LINK_NOT_CONFIGURED');
    expect(aiProviderManager.generateWithMetadata).not.toHaveBeenCalled();
  });

  it('uses the central provider for SEO and Pinterest content and keeps the trusted link separate', async () => {
    const body = '<h2>Detalhes</h2><p>Informações fornecidas no catálogo.</p><script>alert(1)</script><a href="javascript:alert(1)">Clique</a>';
    (aiProviderManager.generateWithMetadata as jest.Mock).mockResolvedValue({
      text: JSON.stringify({
        seoArticle: {
          title: 'Review do produto', h1: 'Análise do produto', metaDescription: 'Confira os detalhes informados.',
          content: body + '<p>' + 'Conteúdo informativo. '.repeat(15) + '</p>', tags: ['review', 'casa'],
        },
        pinterestPin: { title: 'Produto para sua casa', description: 'Veja os detalhes da oferta.', hashtags: ['#casa'] },
      }),
      provider: 'gemini', model: 'gemini-3.8-flash', fallback: false,
    });

    const result = await new ContentGeneratorService().generateContentForProduct('afiliado-1');

    expect(result.affiliateLink).toBe('https://affiliate.example.test/item');
    expect(result.provider).toBe('gemini');
    expect(result.seoArticle.content).not.toContain('<script>');
    expect(result.seoArticle.content).toContain('href="https://affiliate.example.test/item"');
    expect(result.seoArticle.content).not.toContain('javascript:');
    expect(aiProviderManager.generateWithMetadata).toHaveBeenCalledWith(expect.objectContaining({ jsonMode: true }));
  });

  it('does not fabricate fallback reviews when the AI provider is unavailable', async () => {
    (aiProviderManager.generateWithMetadata as jest.Mock).mockResolvedValue(null);

    await expect(new ContentGeneratorService().generateContentForProduct('afiliado-1'))
      .rejects.toThrow('AI_PROVIDER_GENERATION_FAILED');
  });

  it('parses wrapped JSON and sanitizes active HTML', () => {
    expect(parseAIJsonObject('Resposta:\n```json\n{"ok":true}\n```')).toEqual({ ok: true });
    const safe = sanitizeGeneratedHtml('<p onclick="bad()">Seguro</p><script>bad()</script><iframe src="x"></iframe>');
    expect(safe).toContain('<p>Seguro</p>');
    expect(safe).not.toContain('onclick');
    expect(safe).not.toContain('<script>');
    expect(safe).not.toContain('<iframe');
  });
});
