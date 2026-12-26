import { IAffiliateProvider } from '../interfaces/IAffiliateProvider';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

type ClickBankOffer = {
  externalId: string;
  name: string;
  category: string;
  price: number;
  commissionPercent: number;
  vendor: string;
  gravity: number | null;
};

function finite(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeOffer(product: any): ClickBankOffer | null {
  const externalId = String(product?.productCode || product?.id || '').trim().slice(0, 160);
  const name = String(product?.name || product?.title || '').trim().slice(0, 200);
  const vendor = String(product?.vendor || product?.accountNickname || '').trim().toLowerCase();
  const price = finite(product?.price ?? product?.initialPrice);
  const commissionPercent = finite(product?.commissionPercent ?? product?.commission);
  const gravity = finite(product?.gravity);

  // Never manufacture an ID, price, commission, vendor, or product name.
  if (!externalId || !name || !/^[a-z0-9-]{2,80}$/.test(vendor)) return null;
  if (price === null || price <= 0) return null;
  if (commissionPercent === null || commissionPercent < 0 || commissionPercent > 100) return null;

  return {
    externalId,
    name,
    category: String(product?.category || 'general').trim().slice(0, 100),
    price,
    commissionPercent,
    vendor,
    gravity: gravity !== null && gravity >= 0 ? gravity : null,
  };
}

export class ClickBankProvider implements IAffiliateProvider {
  readonly providerName = 'clickbank';

  private get apiKey() { return process.env.CLICKBANK_API_KEY || ''; }
  private get nickname() { return process.env.CLICKBANK_NICKNAME || ''; }

  private get authHeaders() {
    return { Authorization: 'Bearer ' + this.apiKey };
  }

  async fetchOffers(_criteria?: any): Promise<any[]> {
    if (!this.apiKey) {
      console.info('[ClickBank] Importação ignorada: credencial não configurada.');
      return [];
    }

    try {
      const response = await fetch('https://api.clickbank.com/rest/1.3/products', {
        method: 'GET',
        headers: this.authHeaders,
      });

      if (!response.ok) {
        console.warn('[ClickBank] Catálogo indisponível:', response.status);
        return [];
      }

      const responseText = await response.text();
      let payload: any;
      try {
        payload = JSON.parse(responseText);
      } catch {
        console.warn('[ClickBank] Formato de catálogo não suportado; nenhum produto foi importado.');
        return [];
      }

      const products = Array.isArray(payload) ? payload
        : Array.isArray(payload?.products) ? payload.products : [];
      const normalized = products.map(normalizeOffer).filter((item: ClickBankOffer | null): item is ClickBankOffer => Boolean(item));

      console.info('[ClickBank] Ofertas válidas recebidas:', normalized.length, 'de', products.length);
      return normalized.map((offer: ClickBankOffer) => ({ ...offer }));
    } catch (error: unknown) {
      const code = error && typeof error === 'object' && 'code' in error
        ? String((error as any).code).slice(0, 40) : 'NETWORK_ERROR';
      console.warn('[ClickBank] Falha ao consultar catálogo:', code);
      return [];
    }
  }

  async generateAffiliateLink(offerId: string, _affiliateId: string, trackingCode: string): Promise<string> {
    const product = await prisma.afiliadoProduto.findUnique({ where: { id: offerId } });
    if (!product) throw new Error('AFFILIATE_PRODUCT_NOT_FOUND');

    const vendor = String(product.linkAfiliado || '').trim().toLowerCase();
    const nickname = String(this.nickname || '').trim().toLowerCase();
    if (!nickname || !/^[a-z0-9-]{2,80}$/.test(vendor) || !/^[a-z0-9_-]{1,100}$/i.test(trackingCode)) {
      throw new Error('CLICKBANK_LINK_CONFIGURATION_INVALID');
    }

    const url = new URL('https://' + nickname + '.' + vendor + '.hop.clickbank.net/');
    url.searchParams.set('tid', trackingCode);
    return url.toString();
  }

  async processWebhook(rawPayload: any): Promise<{
    externalId: string;
    offerExternalId: string;
    affiliateExternalId: string;
    amount: number;
    commission: number;
    status: 'PENDING' | 'CONFIRMED' | 'REFUNDED' | 'CANCELLED';
    rawPayload: any;
  } | null> {
    const transactionType = String(rawPayload?.transactionType || '').trim().toUpperCase();
    const receipt = String(rawPayload?.receipt || '').trim().slice(0, 200);
    if (!receipt || transactionType === 'TEST') return null;

    const vendor = String(rawPayload?.vendor || '').trim().toLowerCase().slice(0, 160);
    const affiliate = String(rawPayload?.affiliate || this.nickname || '').trim().slice(0, 160);
    const totalAmount = finite(rawPayload?.totalAmount);
    const affiliateCommission = finite(rawPayload?.affiliateCommission);
    if (!vendor || totalAmount === null || totalAmount < 0 ||
        affiliateCommission === null || affiliateCommission < 0 || affiliateCommission > totalAmount) {
      throw new Error('CLICKBANK_WEBHOOK_AMOUNT_INVALID');
    }

    const statusByType: Record<string, 'PENDING' | 'CONFIRMED' | 'REFUNDED' | 'CANCELLED'> = {
      SALE: 'CONFIRMED',
      REFUND: 'REFUNDED',
      CANCELLATION: 'CANCELLED',
      CHARGEBACK: 'CANCELLED',
    };
    const status = statusByType[transactionType];
    if (!status) throw new Error('CLICKBANK_WEBHOOK_EVENT_UNSUPPORTED');

    return {
      externalId: receipt,
      offerExternalId: vendor,
      affiliateExternalId: affiliate,
      amount: totalAmount,
      commission: affiliateCommission,
      status,
      rawPayload,
    };
  }
}

export const clickBankProvider = new ClickBankProvider();
