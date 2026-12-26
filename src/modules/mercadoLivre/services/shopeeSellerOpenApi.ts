import { createHmac } from 'crypto';

const BASE_URL = 'https://partner.shopeemobile.com';

function positiveInteger(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export class ShopeeSellerOpenApi {
  constructor(private readonly tokenSource?: () => Promise<{ shopId: number; accessToken: string }>) {}

  private get partnerId() { return positiveInteger(String(process.env.SHOPEE_PARTNER_ID || '')); }
  private get partnerKey() { return String(process.env.SHOPEE_PARTNER_KEY || '').trim(); }
  private get shopId() { return positiveInteger(String(process.env.SHOPEE_SHOP_ID || '')); }
  private get accessToken() { return String(process.env.SHOPEE_ACCESS_TOKEN || '').trim(); }

  isConfigured(): boolean {
    return Boolean(this.partnerId && this.partnerKey && this.partnerKey.length >= 8 &&
      (this.tokenSource || (this.shopId && this.accessToken.length >= 8)));
  }

  private async request(path: string, extraParams: Record<string, string> = {}) {
    if (!this.partnerId || !this.partnerKey || this.partnerKey.length < 8) throw new Error('SHOPEE_SELLER_NOT_CONFIGURED');
    if (!/^\/api\/v2\/[a-z0-9_/]+$/.test(path)) throw new Error('SHOPEE_SELLER_PATH_INVALID');
    const credentials = this.tokenSource
      ? await this.tokenSource()
      : { shopId: this.shopId as number, accessToken: this.accessToken };
    if (!credentials.shopId || credentials.accessToken.length < 8) throw new Error('SHOPEE_SELLER_NOT_CONFIGURED');

    const timestamp = Math.floor(Date.now() / 1000);
    const baseString = String(this.partnerId) + path + String(timestamp) +
      credentials.accessToken + String(credentials.shopId);
    const sign = createHmac('sha256', this.partnerKey).update(baseString).digest('hex');
    const url = new URL(BASE_URL + path);
    url.searchParams.set('partner_id', String(this.partnerId));
    url.searchParams.set('timestamp', String(timestamp));
    url.searchParams.set('access_token', credentials.accessToken);
    url.searchParams.set('shop_id', String(credentials.shopId));
    url.searchParams.set('sign', sign);
    Object.entries(extraParams).forEach(([key, value]) => url.searchParams.set(key, value));

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': 'Sale-IA-V2-ShopeeSeller/1.0' },
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new Error('SHOPEE_SELLER_NETWORK_ERROR');
    }

    if (!response.ok) {
      throw new Error(response.status === 429
        ? 'SHOPEE_SELLER_RATE_LIMITED'
        : response.status === 401 || response.status === 403
          ? 'SHOPEE_SELLER_AUTHORIZATION_FAILED'
          : 'SHOPEE_SELLER_API_UNAVAILABLE');
    }

    let payload: any;
    try { payload = await response.json(); }
    catch { throw new Error('SHOPEE_SELLER_INVALID_RESPONSE'); }

    if (!payload || typeof payload !== 'object') throw new Error('SHOPEE_SELLER_INVALID_RESPONSE');
    if (payload.error) {
      const error = new Error('SHOPEE_SELLER_API_REJECTED');
      Object.assign(error, { requestId: typeof payload.request_id === 'string' ? payload.request_id : null });
      throw error;
    }
    return {
      requestId: typeof payload.request_id === 'string' ? payload.request_id : null,
      response: payload.response ?? null,
    };
  }

  async getShopInfo() {
    return this.request('/api/v2/shop/get_shop_info');
  }

  async getItemBaseInfo(itemIds: Array<number | string>) {
    if (!Array.isArray(itemIds) || itemIds.length < 1 || itemIds.length > 50) {
      throw new Error('SHOPEE_SELLER_ITEM_IDS_INVALID');
    }
    const normalized = itemIds.map((id) => {
      const parsed = positiveInteger(String(id));
      if (!parsed) throw new Error('SHOPEE_SELLER_ITEM_IDS_INVALID');
      return parsed;
    });
    return this.request('/api/v2/product/get_item_base_info', {
      item_id_list: normalized.join(','),
    });
  }
}

export const shopeeSellerOpenApi = new ShopeeSellerOpenApi();
