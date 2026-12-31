jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    blogFactoryTopic: {
      count: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn(), update: jest.fn(), findMany: jest.fn(),
    },
    blogFactoryArticle: {
      count: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn(), findMany: jest.fn(),
    },
  },
}));
jest.mock('../src/services/ai/aiProviderManager', () => ({
  aiProviderManager: {
    getAvailableProviders: jest.fn(),
    generateWithMetadata: jest.fn(),
  },
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { aiProviderManager } from '../src/services/ai/aiProviderManager';
import { BlogFactoryService, parseGeneratedArticle } from '../src/modules/blogFactory/blogFactory.service';

describe('Blog Factory AI provider integration', () => {
  const service = new BlogFactoryService();
  const originalFeeds = process.env.BLOG_FACTORY_FEEDS;
  const originalOpenAIKey = process.env.OPENAI_API_KEY;
  const originalAIEnabled = process.env.BLOG_FACTORY_AI_ENABLED;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.BLOG_FACTORY_FEEDS = 'https://feeds.example.test/rss.xml';
    delete process.env.OPENAI_API_KEY;
    delete process.env.BLOG_FACTORY_AI_ENABLED;
    (aiProviderManager.getAvailableProviders as jest.Mock).mockReturnValue([
      { name: 'gemini', available: true, model: 'gemini-3.8-flash', enabled: true },
      { name: 'openai', available: false, model: 'gpt-4o-mini', enabled: true },
    ]);
    (prisma.blogFactoryTopic.count as jest.Mock).mockResolvedValue(4);
    (prisma.blogFactoryTopic.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.blogFactoryArticle.count as jest.Mock).mockResolvedValue(2);
    (prisma.blogFactoryTopic.findUnique as jest.Mock).mockResolvedValue({
      id: 'topic-1', title: 'Tema de teste', summary: 'Resumo factual', sourceUrl: 'https://source.example.test/story', status: 'DISCOVERED',
    });
    (prisma.blogFactoryArticle.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.blogFactoryTopic.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.blogFactoryArticle.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.blogFactoryArticle.create as jest.Mock).mockImplementation(async ({ data }: any) => ({ id: 'article-1', ...data }));
    (prisma.blogFactoryTopic.update as jest.Mock).mockResolvedValue({ id: 'topic-1', status: 'ARTICLE_CREATED' });
  });

  afterAll(() => {
    if (originalFeeds === undefined) delete process.env.BLOG_FACTORY_FEEDS; else process.env.BLOG_FACTORY_FEEDS = originalFeeds;
    if (originalOpenAIKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = originalOpenAIKey;
    if (originalAIEnabled === undefined) delete process.env.BLOG_FACTORY_AI_ENABLED; else process.env.BLOG_FACTORY_AI_ENABLED = originalAIEnabled;
  });

  it('parses plain, fenced and prose-wrapped JSON including escaped quotes', () => {
    expect(parseGeneratedArticle('{"title":"Artigo","body":"texto"}').title).toBe('Artigo');
    expect(parseGeneratedArticle('```json\n{"title":"Artigo","body":"texto"}\n```').title).toBe('Artigo');
    expect(parseGeneratedArticle('Resposta:\n{"title":"Ele disse \\"sim\\"","body":"texto"}\nFim').title).toBe('Ele disse "sim"');
    expect(() => parseGeneratedArticle('resposta sem JSON')).toThrow('AI_PROVIDER_INVALID_JSON');
  });

  it('reports Gemini as configured even without an OpenAI key', async () => {
    const status = await service.getStatus();
    expect(status.status).toBe('READY');
    expect(status.aiConfigured).toBe(true);
    expect(status.aiProviders).toEqual([{ name: 'gemini', model: 'gemini-3.8-flash' }]);
  });

  it('generates a human-review draft through the central provider manager', async () => {
    const body = '<p>' + 'Conteúdo editorial original e fundamentado. '.repeat(100) + '</p>';
    (aiProviderManager.generateWithMetadata as jest.Mock).mockResolvedValue({
      text: JSON.stringify({ title: 'Artigo de teste', excerpt: 'Resumo', body, category: 'Tecnologia' }),
      provider: 'gemini', model: 'gemini-3.8-flash', fallback: true,
    });

    const article = await service.generateArticle('topic-1');

    expect(aiProviderManager.generateWithMetadata).toHaveBeenCalledWith(expect.objectContaining({
      temperature: 0.5, jsonMode: true,
    }));
    expect(article.status).toBe('DRAFT');
    expect(article.qualityNotes).toContain('gemini/gemini-3.8-flash (fallback)');
    expect(prisma.blogFactoryTopic.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'topic-1' }, data: { status: 'ARTICLE_CREATED' },
    }));
  });

  it('rejects an article with fewer than 400 words even when the HTML is long', async () => {
    const shortBody = '<p>' + Array.from({ length: 399 }, (_, index) => 'palavra' + index).join(' ') + '</p>';
    (aiProviderManager.generateWithMetadata as jest.Mock).mockResolvedValue({
      text: JSON.stringify({ title: 'Artigo curto', excerpt: 'Resumo', body: shortBody }),
      provider: 'gemini', model: 'gemini-3.8-flash', fallback: false,
    });

    await expect(service.generateArticle('topic-1')).rejects.toThrow('QUALITY_GATE_ARTICLE_TOO_SHORT');

    expect(prisma.blogFactoryArticle.create).not.toHaveBeenCalled();
    expect(prisma.blogFactoryTopic.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'topic-1', status: 'GENERATING_ARTICLE' },
      data: { status: 'DISCOVERED' },
    }));
  });

  it('blocks approval of an existing draft below the 400-word minimum', async () => {
    const body = '<p>' + Array.from({ length: 399 }, (_, index) => 'palavra' + index).join(' ') + '</p>';
    (prisma.blogFactoryArticle.findUnique as jest.Mock).mockResolvedValue({
      id: 'article-1', title: 'Artigo válido', body, status: 'DRAFT',
    });

    await expect(service.approveArticle('article-1')).rejects.toThrow('QUALITY_GATE_INCOMPLETE_ARTICLE');

    expect(prisma.blogFactoryArticle.update).not.toHaveBeenCalled();
  });

  it('fails before RSS discovery when automation requests AI but no provider is available', async () => {
    process.env.BLOG_FACTORY_AI_ENABLED = 'true';
    (aiProviderManager.getAvailableProviders as jest.Mock).mockReturnValue([]);
    (prisma.blogFactoryTopic.findMany as jest.Mock).mockResolvedValue([]);
    const discover = jest.spyOn(service, 'discoverTrends').mockResolvedValue({ discovered: 0, feedsChecked: 0, failures: [] } as any);

    await expect(service.runAutomationCycle()).rejects.toThrow('AI_PROVIDER_NOT_CONFIGURED');

    expect(discover).not.toHaveBeenCalled();
    discover.mockRestore();
  });

  it('restores the topic when no AI provider can generate content', async () => {
    (aiProviderManager.generateWithMetadata as jest.Mock).mockResolvedValue(null);

    await expect(service.generateArticle('topic-1')).rejects.toThrow('AI_PROVIDER_GENERATION_FAILED');

    expect(prisma.blogFactoryTopic.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'topic-1', status: 'GENERATING_ARTICLE' },
      data: { status: 'DISCOVERED' },
    }));
  });
});
