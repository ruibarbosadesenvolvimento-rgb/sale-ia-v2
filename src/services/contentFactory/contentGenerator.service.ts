import { prisma } from '../../modules/mercadoLivre/lib/prisma';
import { aiProviderManager } from '../../services/ai/aiProviderManager';
import { cleanGeneratedText, escapeHtmlAttribute, parseAIJsonObject, sanitizeGeneratedHtml } from './aiContentSafety';

type ContentResponse = {
  seoArticle?: {
    title?: unknown;
    h1?: unknown;
    metaDescription?: unknown;
    content?: unknown;
    tags?: unknown;
  };
  pinterestPin?: {
    title?: unknown;
    description?: unknown;
    hashtags?: unknown;
  };
};

function isHttpsUrl(value: string): boolean {
  try { const url = new URL(value); return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password; } catch { return false; }
}

function stringArray(value: unknown, maxItems: number, maxLength: number): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
      .map(item => item.trim().slice(0, maxLength)).filter(Boolean).slice(0, maxItems)
    : [];
}

export class ContentGeneratorService {
  async generateContentForProduct(productId: string) {
    const product = await prisma.afiliadoProduto.findUnique({ where: { id: productId } });
    if (!product) throw new Error('AFFILIATE_PRODUCT_NOT_FOUND');

    const affiliateLink = cleanGeneratedText(product.linkAfiliado, 1000);
    if (!isHttpsUrl(affiliateLink)) throw new Error('AFFILIATE_LINK_NOT_CONFIGURED');

    const prompt = [
      'Você é um copywriter SEO especializado em conteúdo de produtos para o mercado brasileiro.',
      'Escreva em português brasileiro e retorne JSON com seoArticle e pinterestPin.',
      'Use apenas os dados fornecidos. Não invente preço, desconto, estoque, garantia, avaliações, certificações, desempenho ou benefícios não comprovados.',
      'Se não houver informação suficiente sobre uma característica, não a apresente como fato.',
      'Não inclua HTML de link, URLs ou hrefs no texto. O link de afiliado confiável será retornado separadamente.',
      'seoArticle deve conter title, h1, metaDescription, content em HTML editorial usando h2/h3/p/ul/li/strong, e tags como array.',
      'pinterestPin deve conter title, description e hashtags como array. Use CTA moderado para consultar os detalhes da oferta.',
      JSON.stringify({
        productName: product.nome,
        platform: product.plataforma,
        category: product.categoria,
        price: product.preco,
        commissionPercent: product.comissaoPercentual,
        affiliateLinkAvailable: true,
      }),
    ].join('\n');

    const generation = await aiProviderManager.generateWithMetadata({
      prompt,
      temperature: 0.55,
      jsonMode: true,
    });
    if (!generation?.text) throw new Error('AI_PROVIDER_GENERATION_FAILED');

    const generated = parseAIJsonObject<ContentResponse>(generation.text);
    const article = generated.seoArticle || {};
    const pin = generated.pinterestPin || {};
    const seoArticle = {
      title: cleanGeneratedText(article.title, 160),
      h1: cleanGeneratedText(article.h1, 200),
      metaDescription: cleanGeneratedText(article.metaDescription, 320),
      content: sanitizeGeneratedHtml(cleanGeneratedText(article.content, 30000)) + '<p><a href="' + escapeHtmlAttribute(affiliateLink) + '" rel="nofollow sponsored" target="_blank">Consultar oferta</a></p>',
      tags: stringArray(article.tags, 12, 60),
    };
    const pinterestPin = {
      title: cleanGeneratedText(pin.title, 100),
      description: cleanGeneratedText(pin.description, 500),
      hashtags: stringArray(pin.hashtags, 12, 60),
    };

    if (!seoArticle.title || !seoArticle.h1 || !seoArticle.metaDescription ||
        seoArticle.content.replace(/<[^>]*>/g, ' ').trim().length < 200 ||
        !pinterestPin.title || !pinterestPin.description) {
      throw new Error('AI_PROVIDER_INVALID_CONTENT');
    }

    return {
      productId: product.id,
      productName: product.nome,
      affiliateLink,
      platform: product.plataforma,
      seoArticle,
      pinterestPin,
      provider: generation.provider,
      model: generation.model,
      fallback: generation.fallback,
    };
  }
}
