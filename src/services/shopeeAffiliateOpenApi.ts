import { createHash } from 'crypto';

const ENDPOINT = 'https://open-api.affiliate.shopee.com.br/graphql';

type ShopeeOfferNode = {
  itemId?: string | number;
  productName?: string;
  productLink?: string;
  offerLink?: string;
  imageUrl?: string;
  priceMin?: string | number;
  priceMax?: string | number;
  priceDiscountRate?: string | number;
  sales?: string | number;
  ratingStar?: string | number;
  commissionRate?: string | number;
  sellerCommissionRate?: string | number;
  shopeeCommissionRate?: string | number;
  commission?: string | number;
  shopId?: string | number;
  shopName?: string;
  shopType?: string | number;
  periodStartTime?: number;
  periodEndTime?: number;
};

function finite(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function safeHttps(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function commissionPercent(value: unknown): number | null {
  const raw = finite(value);
  if (raw === null || raw < 0) return null;
  // Shopee documents rates such as 0.0850 as 8.5%; some account reports may
  // already express the rate in percentage points.
  const normalized = raw > 0 && raw <= 1 ? raw * 100 : raw;
  return normalized <= 100 ? Number(normalized.toFixed(4)) : null;
}

export interface ShopeeAffiliateSearchInput {
  keyword?: string;
  page?: number;
  limit?: number;
  sortType?: number;
}

export class ShopeeAffiliateOpenApi {
  private get appId() { return String(process.env.SHOPEE_AFFILIATE_APP_ID || '').trim(); }
  private get secret() { return String(process.env.SHOPEE_AFFILIATE_SECRET || '').trim(); }

  isConfigured(): boolean {
    return Boolean(this.appId && this.secret);
  }

  async searchOffers(input: ShopeeAffiliateSearchInput = {}) {
    if (!this.isConfigured()) throw new Error('SHOPEE_AFFILIATE_NOT_CONFIGURED');

    const keyword = typeof input.keyword === 'string' ? input.keyword.trim().slice(0, 120) : '';
    if (input.keyword !== undefined && (!keyword || keyword.length < 2)) {
      throw new Error('SHOPEE_AFFILIATE_KEYWORD_INVALID');
    }
    const page = Number.isInteger(input.page) ? Math.max(1, Math.min(1000, Number(input.page))) : 1;
    const limit = Number.isInteger(input.limit) ? Math.max(1, Math.min(50, Number(input.limit))) : 20;
    const sortType = [1, 2, 3, 4, 5].includes(Number(input.sortType)) ? Number(input.sortType) : 1;

    const query = `query ProductOfferV2($keyword: String, $page: Int, $limit: Int, $sortType: Int) {
      productOfferV2(keyword: $keyword, page: $page, limit: $limit, sortType: $sortType) {
        nodes {
          itemId productName productLink offerLink imageUrl priceMin priceMax
          priceDiscountRate sales ratingStar commissionRate sellerCommissionRate
          shopeeCommissionRate commission shopId shopName shopType
          periodStartTime periodEndTime
        }
        pageInfo { page limit hasNextPage }
      }
    }`;
    const variables: Record<string, unknown> = { page, limit, sortType };
    if (keyword) variables.keyword = keyword;
    const body = JSON.stringify({ query, variables });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = createHash('sha256')
      .update(this.appId + timestamp + body + this.secret)
      .digest('hex');

    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `SHA256 Credential=${this.appId}, Timestamp=${timestamp}, Signature=${signature}`,
        },
        body,
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new Error('SHOPEE_AFFILIATE_NETWORK_ERROR');
    }

    if (!response.ok) {
      throw new Error(response.status === 429
        ? 'SHOPEE_AFFILIATE_RATE_LIMITED'
        : response.status === 401 || response.status === 403
          ? 'SHOPEE_AFFILIATE_AUTHORIZATION_FAILED'
          : 'SHOPEE_AFFILIATE_API_UNAVAILABLE');
    }

    let payload: any;
    try { payload = await response.json(); }
    catch { throw new Error('SHOPEE_AFFILIATE_INVALID_RESPONSE'); }
    if (Array.isArray(payload?.errors) && payload.errors.length) {
      const code = String(payload.errors[0]?.extensions?.code || '');
      throw new Error(code === '10020' ? 'SHOPEE_AFFILIATE_INVALID_CREDENTIALS' : 'SHOPEE_AFFILIATE_GRAPHQL_ERROR');
    }

    const data = payload?.data?.productOfferV2;
    if (!data || !Array.isArray(data.nodes)) throw new Error('SHOPEE_AFFILIATE_INVALID_RESPONSE');

    const offers = data.nodes.map((node: ShopeeOfferNode) => {
      const externalId = String(node.itemId ?? '').trim();
      const name = String(node.productName || '').trim().slice(0, 200);
      const offerLink = safeHttps(node.offerLink);
      const productLink = safeHttps(node.productLink);
      const priceMin = finite(node.priceMin);
      const priceMax = finite(node.priceMax);
      const rate = commissionPercent(node.commissionRate);
      if (!externalId || !name || !offerLink || priceMin === null || priceMin <= 0 || rate === null) return null;
      return {
        externalId,
        name,
        network: 'SHOPEE_AFFILIATE',
        offerLink,
        productLink,
        imageUrl: safeHttps(node.imageUrl),
        priceMin,
        priceMax,
        currency: 'BRL',
        discountRatePct: finite(node.priceDiscountRate),
        salesObserved: finite(node.sales),
        ratingObserved: finite(node.ratingStar),
        commissionRatePct: rate,
        sellerCommissionRatePct: commissionPercent(node.sellerCommissionRate),
        shopeeCommissionRatePct: commissionPercent(node.shopeeCommissionRate),
        estimatedCommission: finite(node.commission),
        shopId: node.shopId === undefined ? null : String(node.shopId),
        shopName: String(node.shopName || '').slice(0, 200),
        shopType: node.shopType ?? null,
        periodStartTime: finite(node.periodStartTime),
        periodEndTime: finite(node.periodEndTime),
        source: 'SHOPEE_AFFILIATE_OFFICIAL_OPEN_API',
      };
    }).filter(Boolean);

    const pageInfo = data.pageInfo || {};
    return {
      source: 'SHOPEE_AFFILIATE_OFFICIAL_OPEN_API',
      collectedAt: new Date().toISOString(),
      keyword: keyword || null,
      page,
      limit,
      hasNextPage: pageInfo.hasNextPage === true,
      offers,
      discardedCount: data.nodes.length - offers.length,
      warnings: offers.length < data.nodes.length
        ? ['Algumas ofertas foram descartadas por ausência de ID, nome, preço, comissão ou link HTTPS válido.']
        : [],
    };
  }
}

export const shopeeAffiliateOpenApi = new ShopeeAffiliateOpenApi();
