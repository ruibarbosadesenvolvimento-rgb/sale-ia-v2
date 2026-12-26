import { Request, Response } from 'express';
import { ShopeeSellerOpenApi } from '../services/shopeeSellerOpenApi';
import { shopeeSellerTokenService } from '../../../services/shopeeSellerTokenService';

function statusFor(code: string): number {
  if (code === 'SHOPEE_SELLER_NOT_CONFIGURED' || code === 'SHOPEE_SELLER_PARTNER_NOT_CONFIGURED') return 503;
  if (code === 'SHOPEE_SELLER_ITEM_IDS_INVALID' || code === 'SHOPEE_SELLER_TOKENS_INVALID') return 400;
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

function api() {
  return new ShopeeSellerOpenApi(() => shopeeSellerTokenService.getUsableCredentials());
}

export const shopeeSellerController = {
  async status(_req: Request, res: Response) {
    try {
      const tokenStatus = await shopeeSellerTokenService.status();
      const partnerConfigured = Boolean(process.env.SHOPEE_PARTNER_ID &&
        String(process.env.SHOPEE_PARTNER_KEY || '').length >= 8);
      return res.json({
        success: true,
        configured: tokenStatus.configured && partnerConfigured,
        partnerConfigured,
        credentials: tokenStatus.credentialStatus,
        storage: tokenStatus.storage,
        tokenRefresh: tokenStatus.refresh,
        mode: 'READ_ONLY',
        capabilities: ['shop.get_shop_info', 'product.get_item_base_info'],
        notImplemented: ['public catalog search', 'create/update listing', 'stock sync', 'order sync', 'purchase automation'],
        note: 'Tokens ficam criptografados no banco; a renovação rotaciona access_token e refresh_token antes do vencimento.',
      });
    } catch (error) {
      return sendError(res, error);
    }
  },

  async configure(req: Request, res: Response) {
    try {
      const result = await shopeeSellerTokenService.configure({
        shopId: req.body?.shopId,
        accessToken: req.body?.accessToken,
        refreshToken: req.body?.refreshToken,
      });
      return res.status(200).json({ success: true, result });
    } catch (error) {
      return sendError(res, error);
    }
  },

  async shop(_req: Request, res: Response) {
    try {
      return res.json({ success: true, result: await api().getShopInfo() });
    } catch (error) {
      return sendError(res, error);
    }
  },

  async items(req: Request, res: Response) {
    try {
      const itemIds = req.body?.itemIds;
      if (!Array.isArray(itemIds)) return res.status(400).json({ success: false, error: 'SHOPEE_SELLER_ITEM_IDS_INVALID' });
      return res.json({ success: true, result: await api().getItemBaseInfo(itemIds) });
    } catch (error) {
      return sendError(res, error);
    }
  },
};
