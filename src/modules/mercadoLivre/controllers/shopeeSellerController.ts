import { Request, Response } from 'express';
import { shopeeSellerAuthService } from '../services/shopeeSellerAuthService';
import { ShopeeSellerOpenApi } from '../services/shopeeSellerOpenApi';

function statusFor(code: string): number {
  if (code.includes('NOT_CONFIGURED')) return 503;
  if (code.includes('INVALID') || code.includes('CALLBACK')) return 400;
  if (code.includes('RATE_LIMITED')) return 429;
  if (code.includes('REAUTHORIZATION_REQUIRED')) return 409;
  return 502;
}
function sendError(res: Response, error: unknown) {
  const code = error instanceof Error ? error.message : 'SHOPEE_SELLER_REQUEST_FAILED';
  const requestId = error && typeof error === 'object' && 'requestId' in error &&
    typeof (error as { requestId?: unknown }).requestId === 'string'
      ? (error as { requestId: string }).requestId.slice(0, 160) : undefined;
  return res.status(statusFor(code)).json({ success: false, error: code, requestId });
}

export const shopeeSellerController = {
  async start(_req: Request, res: Response) {
    try { return res.json({ success: true, authorizationUrl: await shopeeSellerAuthService.createAuthorizationUrl() }); }
    catch (error) { return sendError(res, error); }
  },

  async callback(req: Request, res: Response) {
    const code = req.query.code;
    const state = req.query.state;
    const shopIdRaw = req.query.shop_id;
    const shopId = typeof shopIdRaw === 'string' && /^\d+$/.test(shopIdRaw) ? Number(shopIdRaw) : NaN;
    try {
      if (typeof code !== 'string' || typeof state !== 'string') throw new Error('SHOPEE_SELLER_OAUTH_CALLBACK_INVALID');
      await shopeeSellerAuthService.completeAuthorization(code, shopId, state);
      return res.redirect('/dashboard/mercadolivre?shopee=connected');
    } catch (error) {
      return res.redirect('/dashboard/mercadolivre?shopee=error&code=' +
        encodeURIComponent(error instanceof Error ? error.message : 'SHOPEE_SELLER_OAUTH_FAILED'));
    }
  },

  async status(_req: Request, res: Response) {
    try {
      return res.json({
        success: true,
        ...await shopeeSellerAuthService.status(),
        mode: 'READ_ONLY',
        capabilities: ['shop.get_shop_info', 'product.get_item_base_info'],
        notImplemented: ['public catalog search', 'create/update listing', 'stock sync', 'order sync', 'purchase automation'],
      });
    } catch (error) { return sendError(res, error); }
  },

  async shop(_req: Request, res: Response) {
    try {
      const tokens = await shopeeSellerAuthService.getValidTokens();
      const api = new ShopeeSellerOpenApi(tokens);
      return res.json({ success: true, result: await api.getShopInfo() });
    } catch (error) { return sendError(res, error); }
  },

  async items(req: Request, res: Response) {
    try {
      const itemIds = req.body?.itemIds;
      if (!Array.isArray(itemIds)) return res.status(400).json({ success: false, error: 'SHOPEE_SELLER_ITEM_IDS_INVALID' });
      const tokens = await shopeeSellerAuthService.getValidTokens();
      const api = new ShopeeSellerOpenApi(tokens);
      return res.json({ success: true, result: await api.getItemBaseInfo(itemIds) });
    } catch (error) { return sendError(res, error); }
  },
};
