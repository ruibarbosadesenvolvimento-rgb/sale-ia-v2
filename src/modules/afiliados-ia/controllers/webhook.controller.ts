import { Request, Response } from 'express';
import { prisma } from '../../mercadoLivre/lib/prisma';
import { timingSafeSecret } from '../../../middlewares/security';

const MAX_EXTERNAL_ID = 200;
const MAX_PRODUCT_ID = 160;
const MAX_PRODUCT_NAME = 200;

function textValue(value: unknown, max: number): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).trim().slice(0, max);
}

function matchesExisting(existing: any, input: {
  provider: string;
  externalId: string;
  productExternalId: string;
  amount: number;
  commission: number;
  status: string;
  affiliateCode: string;
}): boolean {
  return existing.provider === input.provider &&
    Number(existing.amount) === input.amount &&
    Number(existing.commission) === input.commission &&
    existing.status === input.status &&
    existing.produto?.externalId === input.productExternalId &&
    (existing.affiliate?.slug || '') === input.affiliateCode;
}

export const handleAffiliateWebhook = async (req: Request, res: Response) => {
  const expectedKey = process.env.AFFILIATE_WEBHOOK_KEY;
  if (!timingSafeSecret(expectedKey, req.header('x-affiliate-webhook-key'))) {
    return res.status(401).json({ success: false, error: 'AFFILIATE_WEBHOOK_UNAUTHORIZED' });
  }

  const provider = textValue(req.params.provider, 40).toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(provider)) {
    return res.status(400).json({ success: false, error: 'AFFILIATE_PROVIDER_INVALID' });
  }

  const payload = req.body;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return res.status(400).json({ success: false, error: 'AFFILIATE_WEBHOOK_PAYLOAD_INVALID' });
  }

  const rawExternalId = payload.transaction_id ?? payload.id ?? payload.receipt ?? payload.order_id;
  const externalId = textValue(rawExternalId, MAX_EXTERNAL_ID);
  const productExternalId = textValue(payload.product_id ?? payload.produtoid, MAX_PRODUCT_ID);
  const amountRaw = payload.amount ?? payload.valor ?? payload.total;
  const commissionRaw = payload.commission ?? payload.comissao;
  const status = textValue(payload.status, 30).toUpperCase();
  const affiliateCode = textValue(payload.affiliate_code ?? payload.afiliado ?? payload.clickbank_affiliate, 120).toLowerCase();
  const amount = amountRaw === undefined || amountRaw === null || amountRaw === '' ? NaN : Number(amountRaw);
  const commission = commissionRaw === undefined || commissionRaw === null || commissionRaw === '' ? NaN : Number(commissionRaw);

  if (!externalId) return res.status(400).json({ success: false, error: 'AFFILIATE_EXTERNAL_ID_REQUIRED' });
  if (!productExternalId) return res.status(400).json({ success: false, error: 'AFFILIATE_PRODUCT_ID_REQUIRED' });
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
    return res.status(400).json({ success: false, error: 'AFFILIATE_AMOUNT_INVALID' });
  }
  // Never invent a commission percentage or amount when the provider omits it.
  if (!Number.isFinite(commission) || commission < 0 || commission > amount) {
    return res.status(400).json({ success: false, error: 'AFFILIATE_COMMISSION_INVALID' });
  }
  if (!status || !/^[A-Z0-9_-]{1,30}$/.test(status)) {
    return res.status(400).json({ success: false, error: 'AFFILIATE_STATUS_REQUIRED' });
  }
  if (!['PENDING', 'CONFIRMED', 'APPROVED', 'COMPLETED', 'PAID'].includes(status)) {
    return res.status(409).json({ success: false, error: 'AFFILIATE_STATUS_REQUIRES_RECONCILIATION' });
  }

  const productName = textValue(payload.product_name ?? payload.titulo, MAX_PRODUCT_NAME) || `Produto ${productExternalId}`;
  const affiliateUrl = textValue(payload.affiliate_link ?? payload.link, 2048);
  const commissionRate = Number(((commission / amount) * 100).toFixed(4));
  const sanitizedPayload = JSON.stringify({
    provider,
    externalId,
    productExternalId,
    amount,
    commission,
    affiliateCode: affiliateCode || null,
    status,
  });

  const input = { provider, externalId, productExternalId, amount, commission, status, affiliateCode };

  try {
    const existing = await prisma.affiliateTransaction.findUnique({
      where: { externalId },
      include: { produto: { select: { externalId: true } }, affiliate: { select: { slug: true } } },
    });
    if (existing) {
      if (!matchesExisting(existing, input)) {
        return res.status(409).json({ success: false, error: 'AFFILIATE_TRANSACTION_CONFLICT' });
      }
      return res.status(200).json({ success: true, id: existing.id, idempotent: true });
    }

    const result = await prisma.$transaction(async (tx) => {
      const network = await tx.affiliateNetwork.upsert({
        where: { slug: provider },
        create: {
          name: provider,
          slug: provider,
          type: 'AFFILIATE_NETWORK',
          status: 'CONFIGURED',
        },
        update: {},
      });

      let product = await tx.affiliateProduct.findFirst({
        where: { networkId: network.id, externalId: productExternalId },
      });
      if (!product) {
        product = await tx.affiliateProduct.create({
          data: {
            networkId: network.id,
            externalId: productExternalId,
            name: productName,
            price: amount,
            commissionRate,
            commissionAmount: commission,
            affiliateUrl: affiliateUrl || null,
            opportunityScore: 0,
            status: 'DISCOVERED',
          },
        });
      }

      const affiliate = affiliateCode
        ? await tx.affiliate.findFirst({ where: { slug: affiliateCode } })
        : null;

      const transaction = await tx.affiliateTransaction.create({
        data: {
          externalId,
          provider,
          produtoId: product.id,
          affiliateId: affiliate ? affiliate.id : null,
          amount,
          commission,
          status,
          rawPayload: sanitizedPayload,
        },
      });

      if (affiliate) {
        await tx.affiliateSale.create({
          data: {
            affiliateId: affiliate.id,
            externalOrderId: externalId,
            webhookEventId: transaction.id,
            source: provider.toUpperCase(),
            amount,
            commissionRate,
            commissionAmount: commission,
            status: ['CONFIRMED', 'APPROVED', 'COMPLETED', 'PAID'].includes(status) ? 'APPROVED' : 'PENDING',
            metadata: sanitizedPayload,
          },
        });
      }

      return { transaction, affiliateMatched: Boolean(affiliate) };
    });

    return res.status(200).json({
      success: true,
      transactionId: result.transaction.id,
      affiliateMatched: result.affiliateMatched,
      idempotent: false,
    });
  } catch (error: any) {
    if (error?.code === 'P2002') {
      const duplicate = await prisma.affiliateTransaction.findUnique({
        where: { externalId },
        include: { produto: { select: { externalId: true } }, affiliate: { select: { slug: true } } },
      });
      if (duplicate && matchesExisting(duplicate, input)) {
        return res.status(200).json({ success: true, id: duplicate.id, idempotent: true });
      }
      if (duplicate) return res.status(409).json({ success: false, error: 'AFFILIATE_TRANSACTION_CONFLICT' });
    }
    console.error('[AFFILIATE WEBHOOK] Processing failed', {
      requestId: (req as any).requestId,
      provider,
      errorCode: error instanceof Error ? error.message.slice(0, 80) : 'UNKNOWN',
    });
    return res.status(500).json({ success: false, error: 'AFFILIATE_WEBHOOK_PROCESSING_FAILED' });
  }
};
