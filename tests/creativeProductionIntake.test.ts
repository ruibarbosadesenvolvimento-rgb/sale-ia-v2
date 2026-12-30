import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { storeCreativeBatch, listCreativeBatches, listCreativeCatalog, reviewCreativeBatch, resolveCreativeAsset, resolveApprovedCreativeImageAssets, validateCreativeFileSignature } from '../src/modules/creative-production/creative-production.service';

describe('Muse creative production intake', () => {
  let root: string;
  let source: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sale-ia-creative-'));
    source = path.join(root, 'sample.pdf');
    fs.writeFileSync(source, Buffer.from('%PDF-1.4 test'));
  });

  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('stores a review-only batch with checksum and resolvable asset', async () => {
    const manifest = await storeCreativeBatch({
      title: 'Livro de colorir demonstrativo',
      productType: 'COLORING_BOOK',
      files: [{ path: source, originalname: 'livro.pdf', mimetype: 'application/pdf', size: fs.statSync(source).size }],
    }, path.join(root, 'store'));

    expect(manifest.status).toBe('REVIEW_REQUIRED');
    expect(manifest.publicationStatus).toBe('NOT_PUBLISHED');
    expect(manifest.assets).toHaveLength(1);
    expect(manifest.assets[0].sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(listCreativeBatches(path.join(root, 'store'))).toHaveLength(1);
    expect(resolveCreativeAsset(manifest.id, manifest.assets[0].id, path.join(root, 'store'))?.asset.id).toBe(manifest.assets[0].id);
  });

  it('checks file signatures instead of trusting extensions', () => {
    const fakePng = path.join(root, 'fake.png');
    fs.writeFileSync(fakePng, Buffer.from('not an image'));
    const validPng = path.join(root, 'valid.png');
    fs.writeFileSync(validPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]));
    expect(validateCreativeFileSignature(source, 'book.pdf')).toBe(true);
    expect(validateCreativeFileSignature(fakePng, 'image.png')).toBe(false);
    expect(validateCreativeFileSignature(validPng, 'image.png')).toBe(true);
  });

  it('rejects empty title and unsupported product types', async () => {
    await expect(storeCreativeBatch({
      title: ' ',
      productType: 'EBOOK',
      files: [{ path: source, originalname: 'livro.pdf', mimetype: 'application/pdf', size: 10 }],
    }, path.join(root, 'store'))).rejects.toThrow('CREATIVE_TITLE_REQUIRED');
    await expect(storeCreativeBatch({
      title: 'Teste',
      productType: 'UNKNOWN' as any,
      files: [{ path: source, originalname: 'livro.pdf', mimetype: 'application/pdf', size: 10 }],
    }, path.join(root, 'store'))).rejects.toThrow('CREATIVE_PRODUCT_TYPE_INVALID');
  });
  it('supports searchable catalog and one-time audited approval without publication', async () => {
    const store = path.join(root, 'store');
    const manifest = await storeCreativeBatch({
      title: 'Planner comercial 2027',
      productType: 'PLANNER',
      description: 'Planejamento de vendas',
      files: [{ path: source, originalname: 'planner.pdf', mimetype: 'application/pdf', size: fs.statSync(source).size }],
    }, store);

    expect(listCreativeCatalog({ status: 'REVIEW_REQUIRED', query: 'vendas' }, store)).toHaveLength(1);
    const approved = reviewCreativeBatch(manifest.id, {
      decision: 'APPROVED', reviewer: 'Equipe Editorial', reason: 'Conteúdo e arquivos revisados.',
    }, store);
    expect(approved?.status).toBe('APPROVED');
    expect(approved?.publicationStatus).toBe('NOT_PUBLISHED');
    expect(approved?.review?.reviewer).toBe('Equipe Editorial');
    expect(approved?.assets[0].status).toBe('APPROVED');
    expect(listCreativeCatalog({ status: 'APPROVED', productType: 'PLANNER' }, store)).toHaveLength(1);
    expect(listCreativeCatalog({ status: 'REVIEW_REQUIRED' }, store)).toHaveLength(0);
    expect(() => reviewCreativeBatch(manifest.id, {
      decision: 'REJECTED', reviewer: 'Equipe Editorial', reason: 'Tentativa de segunda decisão.',
    }, store)).toThrow('CREATIVE_BATCH_NOT_REVIEWABLE');
  });

  it('requires a decision, reviewer and review reason', async () => {
    const store = path.join(root, 'store');
    const manifest = await storeCreativeBatch({
      title: 'Ebook teste',
      productType: 'EBOOK',
      files: [{ path: source, originalname: 'ebook.pdf', mimetype: 'application/pdf', size: fs.statSync(source).size }],
    }, store);
    expect(() => reviewCreativeBatch(manifest.id, { decision: 'PUBLISH', reviewer: 'AA', reason: 'Motivo válido.' }, store))
      .toThrow('CREATIVE_REVIEW_DECISION_INVALID');
    expect(() => reviewCreativeBatch(manifest.id, { decision: 'APPROVED', reviewer: '', reason: 'Motivo válido.' }, store))
      .toThrow('CREATIVE_REVIEWER_REQUIRED');
    expect(() => reviewCreativeBatch(manifest.id, { decision: 'APPROVED', reviewer: 'AA', reason: 'x' }, store))
      .toThrow('CREATIVE_REVIEW_REASON_REQUIRED');
  });

  it('allows Factory eBooks to consume only approved Muse image batches', async () => {
    const store = path.join(root, 'store');
    const imagePath = path.join(root, 'muse-page.png');
    fs.writeFileSync(imagePath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]));
    const batch = await storeCreativeBatch({
      title: 'Páginas para livro de colorir',
      productType: 'IMAGE_SET',
      source: 'META_MUSE_API',
      files: [{ path: imagePath, originalname: 'pagina-01.png', mimetype: 'image/png', size: fs.statSync(imagePath).size }],
    }, store);

    expect(() => resolveApprovedCreativeImageAssets(batch.id, [batch.assets[0].id], store))
      .toThrow('CREATIVE_IMAGE_BATCH_NOT_APPROVED');

    reviewCreativeBatch(batch.id, {
      decision: 'APPROVED', reviewer: 'Equipe Editorial', reason: 'Imagem revisada e aprovada.',
    }, store);
    const resolved = resolveApprovedCreativeImageAssets(batch.id, [batch.assets[0].id], store);
    expect(resolved).toHaveLength(1);
    expect(fs.existsSync(resolved[0])).toBe(true);
  });

  it('rejects an approved Muse image if its stored content changes after intake', async () => {
    const store = path.join(root, 'store');
    const imagePath = path.join(root, 'muse-page.png');
    fs.writeFileSync(imagePath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]));
    const batch = await storeCreativeBatch({
      title: 'Página alterada após importação',
      productType: 'IMAGE_SET',
      files: [{ path: imagePath, originalname: 'pagina.png', mimetype: 'image/png', size: fs.statSync(imagePath).size }],
    }, store);
    reviewCreativeBatch(batch.id, {
      decision: 'APPROVED', reviewer: 'Equipe Editorial', reason: 'Aprovação antes do teste de integridade.',
    }, store);
    const stored = resolveCreativeAsset(batch.id, batch.assets[0].id, store);
    expect(stored).not.toBeNull();
    fs.appendFileSync(stored!.filePath, Buffer.from('tampered'));

    expect(() => resolveApprovedCreativeImageAssets(batch.id, [batch.assets[0].id], store))
      .toThrow('CREATIVE_IMAGE_ASSET_CHECKSUM_INVALID');
  });

  it('rejects Muse image files whose signature does not match the image extension', async () => {
    const store = path.join(root, 'store');
    const fakeImage = path.join(root, 'fake.png');
    fs.writeFileSync(fakeImage, Buffer.from('not a real PNG'));
    const batch = await storeCreativeBatch({
      title: 'Imagem inválida',
      productType: 'IMAGE_SET',
      files: [{ path: fakeImage, originalname: 'fake.png', mimetype: 'image/png', size: fs.statSync(fakeImage).size }],
    }, store);
    reviewCreativeBatch(batch.id, {
      decision: 'APPROVED', reviewer: 'Equipe Editorial', reason: 'Teste de assinatura de arquivo.',
    }, store);

    expect(() => resolveApprovedCreativeImageAssets(batch.id, [batch.assets[0].id], store))
      .toThrow('CREATIVE_IMAGE_ASSET_INVALID');
  });

});
