const mockPrisma = {
  supplier: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
  product: { findUnique: jest.fn() },
  supplierProduct: { upsert: jest.fn() },
};
jest.mock('@prisma/client', () => ({
  PrismaClient: jest.fn(() => mockPrisma),
}));
jest.mock('../src/middlewares/security', () => ({
  adminAuthorization: (_req: any, _res: any, next: any) => next(),
}));
jest.mock('../src/services/marginAnalysisService', () => ({
  marginAnalysisService: {
    analyzeProduct: jest.fn(),
    generatePurchaseReport: jest.fn(),
  },
}));

import express from 'express';
import request from 'supertest';
import supplierRoutes from '../src/routes/supplierRoutes';
import { marginAnalysisService } from '../src/services/marginAnalysisService';

const app = express();
app.use(express.json());
app.use('/suppliers', supplierRoutes);

describe('Supplier management input validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.supplier.create.mockResolvedValue({ id: 'supplier-1', name: 'Fornecedor Teste' });
    mockPrisma.supplier.findUnique.mockResolvedValue({ id: 'supplier-1', isActive: true });
    mockPrisma.product.findUnique.mockResolvedValue({ id: 'product-1', salePrice: 100 });
    mockPrisma.supplierProduct.upsert.mockResolvedValue({ id: 'link-1' });
    (marginAnalysisService.analyzeProduct as jest.Mock).mockResolvedValue({});
    (marginAnalysisService.generatePurchaseReport as jest.Mock).mockResolvedValue([]);
  });

  it('rejects empty supplier names and malformed contact details', async () => {
    const missingName = await request(app).post('/suppliers').send({ name: '  ' });
    expect(missingName.status).toBe(400);
    expect(missingName.body.error).toBe('SUPPLIER_NAME_REQUIRED');

    const invalidEmail = await request(app).post('/suppliers').send({ name: 'Fornecedor', email: 'email-invalido' });
    expect(invalidEmail.status).toBe(400);
    expect(invalidEmail.body.error).toBe('SUPPLIER_EMAIL_INVALID');

    const unsafeWebsite = await request(app).post('/suppliers').send({ name: 'Fornecedor', website: 'http://example.com' });
    expect(unsafeWebsite.status).toBe(400);
    expect(unsafeWebsite.body.error).toBe('SUPPLIER_WEBSITE_INVALID');
    expect(mockPrisma.supplier.create).not.toHaveBeenCalled();
  });

  it('normalizes and creates a valid supplier without exposing database errors', async () => {
    const response = await request(app).post('/suppliers').send({
      name: '  Fornecedor Teste  ', contactName: 'Contato', phone: '+55 11 99999-9999',
      email: 'CONTATO@EXAMPLE.COM', website: 'https://example.com',
    });

    expect(response.status).toBe(201);
    expect(mockPrisma.supplier.create).toHaveBeenCalledWith({
      data: {
        name: 'Fornecedor Teste', contactName: 'Contato', phone: '+55 11 99999-9999',
        email: 'contato@example.com', website: 'https://example.com',
      },
    });
  });

  it('validates costs and quantities before linking a supplier product', async () => {
    const invalid = await request(app).post('/suppliers/product-link').send({
      supplierId: 'supplier-1', productId: 'product-1', costPrice: -1,
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toBe('SUPPLIER_COST_PRICE_INVALID');
    expect(mockPrisma.supplierProduct.upsert).not.toHaveBeenCalled();

    const valid = await request(app).post('/suppliers/product-link').send({
      supplierId: 'supplier-1', productId: 'product-1', costPrice: 35.5,
      minQuantity: 2, leadTimeDays: 7,
    });
    expect(valid.status).toBe(200);
    expect(mockPrisma.supplierProduct.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { supplierId_productId: { supplierId: 'supplier-1', productId: 'product-1' } },
      create: { supplierId: 'supplier-1', productId: 'product-1', costPrice: 35.5, minQuantity: 2, leadTimeDays: 7 },
    }));
    expect(marginAnalysisService.analyzeProduct).toHaveBeenCalledWith('product-1', 100);
  });

  it('rejects invalid purchase report targets instead of silently using a default', async () => {
    const response = await request(app).get('/suppliers/purchase-report?target=-100');
    expect(response.status).toBe(400);
    expect(response.body.error).toBe('PURCHASE_REPORT_TARGET_INVALID');
    expect(marginAnalysisService.generatePurchaseReport).not.toHaveBeenCalled();
  });
});
