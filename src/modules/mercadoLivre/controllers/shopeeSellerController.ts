import { Request, Response } from 'express';
import { shopeeSellerOpenApi } from '../services/shopeeSellerOpenApi';

function statusFor(code: string): number {
  if (code === 'SHOPEE_SELLER_NOT_CONFIGURED') return 503;
  if (code === 'SHOPEE_SELLER_ITEM_IDS_INVALID') return 400;
  if (code === 'SHOPEE_SELLER_RATE_LIMITED') return 429;
  if (code === 'SHOPEE_SELLER_AUTHORIZATION_FAILED') return 503;
  return 502;
}

function sendError(res: Response, error: unknown) {
  const code = error instanceof Error ? error.message : 'SHOPEE_SELLER_REQUEST_FAILED';
  const requestId = error && typeof error === 'object' && 'requestId' in error &&
    typeof (error as { requestId?: unknown }).requestId === 'string'
      ? (error as { requestId: string }).requestId.slice(0, 160)
      : undefined;
  return res.status(statusFor(code)).json({ success: false, error: code, requestId });
}

export const shopeeSellerController = {
  status(_req: Request, res: Response) {
    return res.json({
      success: true,
      configured: shopeeSellerOpenApi.isConfigured(),
      mode: 'READ_ONLY',
      requiredEnvironment: ['SHOPEE_PARTNER_ID', 'SHOPEE_PARTNER_KEY', 'SHOPEE_SHOP_ID', 'SHOPEE_ACCESS_TOKEN'],
      capabilities: ['shop.get_shop_info', 'product.get_item_base_info'],
      notImplemented: ['public catalog search', 'create/update listing', 'stock sync', 'order sync', 'purchase automation'],
      note: 'A presença das credenciais é verificada; a autorização e as permissões só são confirmadas por uma chamada real.',
    });
  },

  async shop(_req: Request, res: Response) {
    try {
      return res.json({ success: true, result: await shopeeSellerOpenApi.getShopInfo() });
    } catch (error) {
      return sendError(res, error);
    }
  },

  async items(req: Request, res: Response) {
    try {
      const itemIds = req.body?.itemIds;
      if (!Array.isArray(itemIds)) return res.status(400).json({ success: false, error: 'SHOPEE_SELLER_ITEM_IDS_INVALID' });
      return res.json({ success: true, result: await shopeeSellerOpenApi.getItemBaseInfo(itemIds) });
    } catch (error) {
      return sendError(res, error);
    }
  },
};
