import { Request, Response } from 'express';
import { prisma } from '../modules/mercadoLivre/lib/prisma';
import { shopeeAffiliateOpenApi } from '../services/shopeeAffiliateOpenApi';

function errorStatus(code: string): number {
  if (code === 'SHOPEE_AFFILIATE_NOT_CONFIGURED') return 503;
  if (code === 'SHOPEE_AFFILIATE_KEYWORD_INVALID') return 400;
  if (code === 'SHOPEE_AFFILIATE_RATE_LIMITED') return 429;
  if (code === 'SHOPEE_AFFILIATE_INVALID_CREDENTIALS' || code === 'SHOPEE_AFFILIATE_AUTHORIZATION_FAILED') return 503;
  return 502;
}

export const shopeeAffiliateController = {
  status(_req: Request, res: Response) {
    return res.json({
      success: true,
      configured: shopeeAffiliateOpenApi.isConfigured(),
      provider: 'SHOPEE_AFFILIATE_OFFICIAL_OPEN_API',
      requiredEnvironment: ['SHOPEE_AFFILIATE_APP_ID', 'SHOPEE_AFFILIATE_SECRET'],
      note: 'A presença das credenciais é verificada; o status não garante que a Shopee já autorizou o aplicativo.',
    });
  },

  async search(req: Request, res: Response) {
    try {
      const result = await shopeeAffiliateOpenApi.searchOffers(req.body || {});
      return res.json({ success: true, result });
    } catch (error: unknown) {
      const code = error instanceof Error ? error.message : 'SHOPEE_AFFILIATE_SEARCH_FAILED';
      return res.status(errorStatus(code)).json({ success: false, error: code });
    }
  },

  async import(req: Request, res: Response) {
    try {
      const result = await shopeeAffiliateOpenApi.searchOffers(req.body || {});
      let created = 0;
      let updated = 0;
      for (const offer of result.offers) {
        const existing = await prisma.affiliateOffer.findFirst({
          where: { network: 'shopee', externalId: offer.externalId },
        });
        const data = {
          name: offer.name,
          network: 'shopee',
          externalId: offer.externalId,
          destinationUrl: offer.offerLink,
          category: 'Shopee',
          commissionRate: offer.commissionRatePct,
          metadata: JSON.stringify({
            source: offer.source,
            productLink: offer.productLink,
            imageUrl: offer.imageUrl,
            priceMin: offer.priceMin,
            priceMax: offer.priceMax,
            currency: offer.currency,
            discountRatePct: offer.discountRatePct,
            salesObserved: offer.salesObserved,
            ratingObserved: offer.ratingObserved,
            sellerCommissionRatePct: offer.sellerCommissionRatePct,
            shopeeCommissionRatePct: offer.shopeeCommissionRatePct,
            estimatedCommission: offer.estimatedCommission,
            shopId: offer.shopId,
            shopName: offer.shopName,
            shopType: offer.shopType,
            periodStartTime: offer.periodStartTime,
            periodEndTime: offer.periodEndTime,
            collectedAt: result.collectedAt,
          }),
        };
        if (existing) {
          await prisma.affiliateOffer.update({ where: { id: existing.id }, data });
          updated++;
        } else {
          await prisma.affiliateOffer.create({ data });
          created++;
        }
      }
      return res.json({
        success: true,
        created,
        updated,
        skipped: result.warnings.length,
        total: result.offers.length,
        warnings: result.warnings,
      });
    } catch (error: unknown) {
      const code = error instanceof Error ? error.message : 'SHOPEE_AFFILIATE_IMPORT_FAILED';
      return res.status(errorStatus(code)).json({ success: false, error: code });
    }
  },
};
