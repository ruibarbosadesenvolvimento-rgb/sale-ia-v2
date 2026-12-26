import { Request, Response } from 'express';
import { ContentGeneratorService } from '../services/contentFactory/contentGenerator.service';
import { generateContentForAllActiveProducts } from '../services/contentFactory/affiliateContentGenerator.service';
import { aiProviderManager } from '../services/ai/aiProviderManager';

const generator = new ContentGeneratorService();

function errorResponse(res: Response, error: unknown) {
  const code = error instanceof Error ? error.message : 'CONTENT_GENERATION_FAILED';
  const status = code.startsWith('AI_PROVIDER_') ? 503
    : code === 'AFFILIATE_PRODUCT_NOT_FOUND' ? 404
    : code === 'AFFILIATE_LINK_NOT_CONFIGURED' ? 409
    : 500;
  return res.status(status).json({ sucesso: false, erro: code });
}

export const contentFactoryController = {
  async generateOne(req: Request, res: Response) {
    try {
      const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
      if (!productId) return res.status(400).json({ sucesso: false, erro: 'productId obrigatorio' });
      const content = await generator.generateContentForProduct(productId);
      return res.json({ sucesso: true, dados: content });
    } catch (error: unknown) {
      return errorResponse(res, error);
    }
  },

  async generateLatest(_req: Request, res: Response) {
    try {
      const available = aiProviderManager.getAvailableProviders().some(provider => provider.available);
      if (!available) return res.status(503).json({ sucesso: false, erro: 'AI_PROVIDER_NOT_CONFIGURED' });
      const results = await generateContentForAllActiveProducts();
      const failures = results.filter(result => !result.success).length;
      return res.json({
        sucesso: failures === 0,
        parcial: failures > 0 && failures < results.length,
        dados: results,
        total: results.length,
        falhas: failures,
      });
    } catch (error: unknown) {
      return errorResponse(res, error);
    }
  },
};
