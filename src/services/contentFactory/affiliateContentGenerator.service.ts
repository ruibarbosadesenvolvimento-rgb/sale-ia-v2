import { prisma } from '../../modules/mercadoLivre/lib/prisma';
import { aiProviderManager } from '../../services/ai/aiProviderManager';
import { cleanGeneratedText, parseAIJsonObject } from './aiContentSafety';

export interface GeneratedContent {
  copyId: string;
  creativeId: string;
  videoPrompt: string;
  elevenLabsScript: string;
  instagramCaption: string;
  affiliateLink: string;
  provider: string;
  model: string;
  fallback: boolean;
}

type AffiliateCreativeResponse = {
  videoPrompt4K?: unknown;
  elevenLabsScript?: unknown;
  instagramCaption?: unknown;
};

function isHttpsUrl(value: string): boolean {
  try { const url = new URL(value); return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password; } catch { return false; }
}

export const generateAffiliateContent = async (
  productId: string
): Promise<GeneratedContent> => {
  const product = await prisma.affiliateProduct.findUnique({ where: { id: productId } });
  if (!product) throw new Error('AFFILIATE_PRODUCT_NOT_FOUND');

  const affiliateLink = cleanGeneratedText(product.affiliateUrl, 1000);
  if (!isHttpsUrl(affiliateLink)) throw new Error('AFFILIATE_LINK_NOT_CONFIGURED');

  const prompt = [
    'Você é especialista em marketing de afiliados, copywriting responsável e direção de vídeos curtos.',
    'Crie conteúdo em português brasileiro. Não invente preço, desconto, garantia, resultados, certificações, avaliações, estoque ou características não fornecidas.',
    'Use somente os dados fornecidos. Se a descrição não comprovar um benefício, não o afirme como fato; use linguagem neutra.',
    'Não inclua links HTML nem crie URLs. O link de afiliado confiável será fornecido separadamente pelo sistema.',
    'Retorne somente JSON válido com: videoPrompt4K, elevenLabsScript, instagramCaption.',
    'videoPrompt4K: prompt visual detalhado em inglês para vídeo comercial, sem texto ou alegações enganosas.',
    'elevenLabsScript: roteiro falado em português, até 150 palavras, com gancho, contexto, convite para consultar detalhes e CTA moderado.',
    'instagramCaption: legenda em português, gancho, até três pontos informativos sustentados pelos dados e CTA; inclua hashtags pertinentes.',
    JSON.stringify({
      productName: product.name,
      category: product.category,
      description: product.description,
      affiliateLinkAvailable: true,
    }),
  ].join('\n');

  const generation = await aiProviderManager.generateWithMetadata({
    prompt,
    temperature: 0.65,
    jsonMode: true,
  });
  if (!generation?.text) throw new Error('AI_PROVIDER_GENERATION_FAILED');

  const generated = parseAIJsonObject<AffiliateCreativeResponse>(generation.text);
  const videoPrompt = cleanGeneratedText(generated.videoPrompt4K, 4000);
  const elevenLabsScript = cleanGeneratedText(generated.elevenLabsScript, 2000);
  const instagramCaption = cleanGeneratedText(generated.instagramCaption, 2000);
  if (!videoPrompt || !elevenLabsScript || !instagramCaption) {
    throw new Error('AI_PROVIDER_INVALID_CONTENT');
  }

  const result = await prisma.$transaction(async (tx) => {
    const copyRecord = await tx.affiliateCopy.create({
      data: {
        produtoId: product.id,
        tipo: 'video_script_and_caption',
        conteudo: JSON.stringify({
          roteiroVoz: elevenLabsScript,
          legenda: instagramCaption,
          affiliateLink,
          provider: generation.provider,
          model: generation.model,
          fallback: generation.fallback,
        }),
        canal: 'instagram',
        status: 'ATIVO',
      },
    });

    const creativeRecord = await tx.affiliateCreative.create({
      data: {
        produtoId: product.id,
        tipo: 'video',
        descricao: 'Conteúdo gerado por IA (' + generation.provider + '/' + generation.model + ') para ' + product.name,
        promptUsado: videoPrompt,
        status: 'ATIVO',
      },
    });

    return { copyRecord, creativeRecord };
  });

  return {
    copyId: result.copyRecord.id,
    creativeId: result.creativeRecord.id,
    videoPrompt,
    elevenLabsScript,
    instagramCaption,
    affiliateLink,
    provider: generation.provider,
    model: generation.model,
    fallback: generation.fallback,
  };
};

export const generateContentForAllActiveProducts = async () => {
  const products = await prisma.affiliateProduct.findMany({
    where: {
      status: { in: ['ATIVO', 'SHORTLISTED', 'ANALYZED'] },
      criativos: { none: {} },
    },
    take: 5,
  });

  const results = [];
  for (const product of products) {
    try {
      const result = await generateAffiliateContent(product.id);
      results.push({ productId: product.id, success: true, ...result });
      await new Promise(resolve => setTimeout(resolve, 2000));
    } catch (error) {
      const code = error instanceof Error ? error.message : 'CONTENT_GENERATION_FAILED';
      results.push({ productId: product.id, success: false, error: code });
    }
  }
  return results;
};
