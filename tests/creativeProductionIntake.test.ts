import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { storeCreativeBatch, listCreativeBatches, resolveCreativeAsset, validateCreativeFileSignature } from '../src/modules/creative-production/creative-production.service';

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
});
