import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { marginAnalysisService } from '../services/marginAnalysisService';
import { adminAuthorization } from '../middlewares/security';

const router = Router();
router.use(adminAuthorization);
const prisma = new PrismaClient();

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized ? normalized.slice(0, max) : null;
}

function validHttpsUrl(value: string | null): boolean {
  if (!value) return true;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

function error(res: Response, status = 500, code = 'SUPPLIER_OPERATION_FAILED') {
  return res.status(status).json({ success: false, error: code });
}

// Listar fornecedores ativos.
router.get('/', async (_req: Request, res: Response) => {
  try {
    const suppliers = await prisma.supplier.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
    return res.json({ success: true, suppliers });
  } catch {
    return error(res);
  }
});

// Cadastrar fornecedor com validação e normalização dos dados de contato.
router.post('/', async (req: Request, res: Response) => {
  const name = text(req.body?.name, 160);
  const contactName = text(req.body?.contactName, 160);
  const phone = text(req.body?.phone, 30);
  const email = text(req.body?.email, 254)?.toLowerCase() || null;
  const website = text(req.body?.website, 500);

  if (!name) return error(res, 400, 'SUPPLIER_NAME_REQUIRED');
  if (phone && !/^[+()\d .-]{7,30}$/.test(phone)) return error(res, 400, 'SUPPLIER_PHONE_INVALID');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error(res, 400, 'SUPPLIER_EMAIL_INVALID');
  if (!validHttpsUrl(website)) return error(res, 400, 'SUPPLIER_WEBSITE_INVALID');

  try {
    const supplier = await prisma.supplier.create({
      data: { name, contactName, phone, email, website },
    });
    return res.status(201).json({ success: true, supplier });
  } catch {
    return error(res);
  }
});

// Vincular produto ao fornecedor sem duplicar a relação.
router.post('/product-link', async (req: Request, res: Response) => {
  const supplierId = text(req.body?.supplierId, 100);
  const productId = text(req.body?.productId, 100);
  const costPrice = req.body?.costPrice;
  const minQuantity = req.body?.minQuantity === undefined ? 1 : req.body.minQuantity;
  const leadTimeDays = req.body?.leadTimeDays === undefined ? 7 : req.body.leadTimeDays;

  if (!supplierId || !productId) return error(res, 400, 'SUPPLIER_AND_PRODUCT_REQUIRED');
  if (typeof costPrice !== 'number' || !Number.isFinite(costPrice) || costPrice < 0 || costPrice > 100000000) {
    return error(res, 400, 'SUPPLIER_COST_PRICE_INVALID');
  }
  if (!Number.isInteger(minQuantity) || minQuantity < 1 || minQuantity > 1000000) {
    return error(res, 400, 'SUPPLIER_MIN_QUANTITY_INVALID');
  }
  if (!Number.isInteger(leadTimeDays) || leadTimeDays < 0 || leadTimeDays > 3650) {
    return error(res, 400, 'SUPPLIER_LEAD_TIME_INVALID');
  }

  try {
    const [supplier, product] = await Promise.all([
      prisma.supplier.findUnique({ where: { id: supplierId } }),
      prisma.product.findUnique({ where: { id: productId } }),
    ]);
    if (!supplier || !supplier.isActive) return error(res, 404, 'SUPPLIER_NOT_FOUND');
    if (!product) return error(res, 404, 'PRODUCT_NOT_FOUND');

    const sp = await prisma.supplierProduct.upsert({
      where: { supplierId_productId: { supplierId, productId } },
      update: { costPrice, minQuantity, leadTimeDays },
      create: { supplierId, productId, costPrice, minQuantity, leadTimeDays },
      include: { supplier: true },
    });

    await marginAnalysisService.analyzeProduct(productId, product.salePrice);
    return res.json({ success: true, sp });
  } catch {
    return error(res);
  }
});

// Gerar relatório de sugestão de compra com meta validada.
router.get('/purchase-report', async (req: Request, res: Response) => {
  const targetSales = req.query.target === undefined ? 10000 : Number(req.query.target);
  if (!Number.isFinite(targetSales) || targetSales <= 0 || targetSales > 1000000000) {
    return error(res, 400, 'PURCHASE_REPORT_TARGET_INVALID');
  }
  try {
    const report = await marginAnalysisService.generatePurchaseReport(targetSales);
    return res.json({ success: true, targetSales, report });
  } catch {
    return error(res);
  }
});

export default router;
