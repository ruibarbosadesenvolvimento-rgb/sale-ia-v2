import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type CreativeProductType = 'VIDEO' | 'IMAGE_SET' | 'EBOOK' | 'COLORING_BOOK' | 'PLANNER' | 'BOOK' | 'OTHER';

export interface CreativeIntakeFile {
  path: string;
  originalname: string;
  mimetype: string;
  size: number;
}

export interface CreativeBatchInput {
  title: string;
  productType: CreativeProductType;
  description?: string;
  source?: string;
  files: CreativeIntakeFile[];
}

export interface CreativeAssetManifest {
  id: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  size: number;
  sha256: string;
  status: 'REVIEW_REQUIRED' | 'APPROVED' | 'REJECTED';
}

export interface CreativeReviewRecord {
  decision: 'APPROVED' | 'REJECTED';
  reviewer: string;
  reason: string;
  reviewedAt: string;
}

export interface CreativeBatchManifest {
  id: string;
  title: string;
  productType: CreativeProductType;
  description: string;
  source: string;
  status: 'REVIEW_REQUIRED' | 'APPROVED' | 'REJECTED';
  publicationStatus: 'NOT_PUBLISHED';
  review?: CreativeReviewRecord;
  createdAt: string;
  assets: CreativeAssetManifest[];
}

const TYPES = new Set<CreativeProductType>(['VIDEO', 'IMAGE_SET', 'EBOOK', 'COLORING_BOOK', 'PLANNER', 'BOOK', 'OTHER']);

export function creativeStorageRoot(): string {
  return path.resolve(process.env.CREATIVE_PRODUCTION_DIR || path.join(process.cwd(), 'storage', 'creative-production'));
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function within(parent: string, candidate: string): boolean {
  const relative = path.relative(parent, candidate);
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}


export function validateCreativeFileSignature(filePath: string, originalName: string): boolean {
  const extension = path.extname(originalName).toLowerCase();
  const fd = fs.openSync(filePath, 'r');
  const header = Buffer.alloc(16);
  let bytesRead = 0;
  try { bytesRead = fs.readSync(fd, header, 0, header.length, 0); }
  finally { fs.closeSync(fd); }
  const starts = (...bytes: number[]) => bytesRead >= bytes.length && bytes.every((value, index) => header[index] === value);
  switch (extension) {
    case '.png': return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case '.jpg':
    case '.jpeg': return starts(0xff, 0xd8, 0xff);
    case '.webp': return starts(0x52, 0x49, 0x46, 0x46) && header.toString('ascii', 8, 12) === 'WEBP';
    case '.pdf': return header.toString('ascii', 0, 5) === '%PDF-';
    case '.zip':
    case '.docx':
    case '.xlsx':
    case '.epub': return starts(0x50, 0x4b, 0x03, 0x04) || starts(0x50, 0x4b, 0x05, 0x06) || starts(0x50, 0x4b, 0x07, 0x08);
    case '.mp4':
    case '.mov': return bytesRead >= 12 && header.toString('ascii', 4, 8) === 'ftyp';
    case '.webm': return starts(0x1a, 0x45, 0xdf, 0xa3);
    case '.wav': return starts(0x52, 0x49, 0x46, 0x46) && header.toString('ascii', 8, 12) === 'WAVE';
    case '.mp3': return starts(0x49, 0x44, 0x33) || (bytesRead >= 2 && header[0] === 0xff && (header[1] & 0xe0) === 0xe0);
    case '.md':
    case '.txt': return true;
    default: return false;
  }
}

export function validateCreativeProductType(value: unknown): value is CreativeProductType {
  return typeof value === 'string' && TYPES.has(value as CreativeProductType);
}

export async function storeCreativeBatch(input: CreativeBatchInput, root = creativeStorageRoot()): Promise<CreativeBatchManifest> {
  const title = String(input.title || '').trim().slice(0, 180);
  if (!title) throw new Error('CREATIVE_TITLE_REQUIRED');
  if (!validateCreativeProductType(input.productType)) throw new Error('CREATIVE_PRODUCT_TYPE_INVALID');
  if (!Array.isArray(input.files) || input.files.length < 1 || input.files.length > 10) throw new Error('CREATIVE_FILES_COUNT_INVALID');

  const totalBytes = input.files.reduce((sum, file) => sum + Number(file.size || 0), 0);
  if (totalBytes > 250 * 1024 * 1024) throw new Error('CREATIVE_BATCH_TOO_LARGE');

  fs.mkdirSync(root, { recursive: true });
  const batchId = crypto.randomUUID();
  const batchDir = path.join(root, batchId);
  fs.mkdirSync(batchDir, { recursive: false });

  try {
    const assets: CreativeAssetManifest[] = input.files.map(file => {
      const ext = path.extname(file.originalname).toLowerCase();
      const assetId = crypto.randomUUID();
      const storedName = assetId + ext;
      const destination = path.join(batchDir, storedName);
      const source = path.resolve(file.path);
      if (!fs.existsSync(source) || !fs.statSync(source).isFile()) throw new Error('CREATIVE_UPLOAD_FILE_INVALID');
      fs.renameSync(source, destination);
      return {
        id: assetId,
        originalName: path.basename(file.originalname).slice(0, 180),
        storedName,
        mimeType: String(file.mimetype || 'application/octet-stream').slice(0, 120),
        size: fs.statSync(destination).size,
        sha256: sha256File(destination),
        status: 'REVIEW_REQUIRED',
      };
    });

    const manifest: CreativeBatchManifest = {
      id: batchId,
      title,
      productType: input.productType,
      description: String(input.description || '').trim().slice(0, 2000),
      source: String(input.source || 'MUSE').trim().slice(0, 40) || 'MUSE',
      status: 'REVIEW_REQUIRED',
      publicationStatus: 'NOT_PUBLISHED',
      createdAt: new Date().toISOString(),
      assets,
    };
    fs.writeFileSync(path.join(batchDir, 'manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx' });
    return manifest;
  } catch (error) {
    fs.rmSync(batchDir, { recursive: true, force: true });
    throw error;
  }
}

export function listCreativeBatches(root = creativeStorageRoot()): CreativeBatchManifest[] {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && /^[0-9a-f-]{36}$/i.test(entry.name))
    .map(entry => {
      try {
        const manifestPath = path.join(root, entry.name, 'manifest.json');
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as CreativeBatchManifest;
        return manifest && manifest.id === entry.name ? manifest : null;
      } catch {
        return null;
      }
    })
    .filter((item): item is CreativeBatchManifest => Boolean(item))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100);
}


export function reviewCreativeBatch(
  batchId: string,
  input: { decision: unknown; reviewer: unknown; reason: unknown },
  root = creativeStorageRoot(),
): CreativeBatchManifest | null {
  if (!/^[0-9a-f-]{36}$/i.test(batchId)) return null;
  const decision = String(input.decision || '').trim().toUpperCase();
  const reviewer = String(input.reviewer || '').trim().slice(0, 120);
  const reason = String(input.reason || '').trim().slice(0, 1000);
  if (decision !== 'APPROVED' && decision !== 'REJECTED') throw new Error('CREATIVE_REVIEW_DECISION_INVALID');
  if (reviewer.length < 2) throw new Error('CREATIVE_REVIEWER_REQUIRED');
  if (reason.length < 5) throw new Error('CREATIVE_REVIEW_REASON_REQUIRED');

  try {
    const realRoot = fs.realpathSync(root);
    const batchDir = fs.realpathSync(path.join(realRoot, batchId));
    if (!within(realRoot, batchDir)) return null;
    const manifestPath = path.join(batchDir, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as CreativeBatchManifest;
    if (manifest.id !== batchId || manifest.status !== 'REVIEW_REQUIRED') throw new Error('CREATIVE_BATCH_NOT_REVIEWABLE');
    const updated: CreativeBatchManifest = {
      ...manifest,
      status: decision,
      publicationStatus: 'NOT_PUBLISHED',
      review: { decision, reviewer, reason, reviewedAt: new Date().toISOString() },
      assets: manifest.assets.map(asset => ({ ...asset, status: decision })),
    };
    const temporaryPath = path.join(batchDir, '.manifest-' + crypto.randomUUID() + '.tmp');
    try {
      fs.writeFileSync(temporaryPath, JSON.stringify(updated, null, 2), { flag: 'wx' });
      fs.renameSync(temporaryPath, manifestPath);
    } finally {
      try { if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath); } catch { /* best-effort temp cleanup */ }
    }
    return updated;
  } catch (error) {
    if (error instanceof Error && error.message === 'CREATIVE_BATCH_NOT_REVIEWABLE') throw error;
    return null;
  }
}

export function listCreativeCatalog(
  filters: { status?: string; productType?: string; query?: string } = {},
  root = creativeStorageRoot(),
): CreativeBatchManifest[] {
  const status = String(filters.status || '').trim().toUpperCase();
  const productType = String(filters.productType || '').trim().toUpperCase();
  const query = String(filters.query || '').trim().toLocaleLowerCase('pt-BR');
  return listCreativeBatches(root).filter(batch => {
    if (status && batch.status !== status) return false;
    if (productType && batch.productType !== productType) return false;
    if (query && ![batch.title, batch.description, ...batch.assets.map(asset => asset.originalName)]
      .some(value => String(value || '').toLocaleLowerCase('pt-BR').includes(query))) return false;
    return true;
  });
}

export function resolveCreativeAsset(batchId: string, assetId: string, root = creativeStorageRoot()): { filePath: string; asset: CreativeAssetManifest } | null {
  if (!/^[0-9a-f-]{36}$/i.test(batchId) || !/^[0-9a-f-]{36}$/i.test(assetId)) return null;
  try {
    const realRoot = fs.realpathSync(root);
    const batchDir = fs.realpathSync(path.join(realRoot, batchId));
    if (!within(realRoot, batchDir)) return null;
    const manifest = JSON.parse(fs.readFileSync(path.join(batchDir, 'manifest.json'), 'utf8')) as CreativeBatchManifest;
    if (manifest.id !== batchId || !Array.isArray(manifest.assets)) return null;
    const asset = manifest.assets.find(item => item.id === assetId);
    if (!asset || path.basename(asset.storedName) !== asset.storedName) return null;
    const filePath = fs.realpathSync(path.join(batchDir, asset.storedName));
    if (!within(batchDir, filePath) || !fs.statSync(filePath).isFile()) return null;
    return { filePath, asset };
  } catch {
    return null;
  }
}


export function resolveApprovedCreativeImageAssets(
  batchId: string,
  assetIds: unknown[],
  root = creativeStorageRoot(),
): string[] {
  if (!/^[0-9a-f-]{36}$/i.test(batchId) || !Array.isArray(assetIds) ||
      assetIds.length < 1 || assetIds.length > 50 ||
      assetIds.some(id => typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) ||
      new Set(assetIds).size !== assetIds.length) {
    throw new Error('CREATIVE_IMAGE_SELECTION_INVALID');
  }

  let manifest: CreativeBatchManifest;
  try {
    const realRoot = fs.realpathSync(root);
    const batchDir = fs.realpathSync(path.join(realRoot, batchId));
    if (!within(realRoot, batchDir)) throw new Error('CREATIVE_IMAGE_BATCH_INVALID');
    manifest = JSON.parse(fs.readFileSync(path.join(batchDir, 'manifest.json'), 'utf8')) as CreativeBatchManifest;
  } catch {
    throw new Error('CREATIVE_IMAGE_BATCH_INVALID');
  }

  if (!manifest || typeof manifest !== 'object' || manifest.id !== batchId || !Array.isArray(manifest.assets)) {
    throw new Error('CREATIVE_IMAGE_BATCH_INVALID');
  }
  if (manifest.status !== 'APPROVED' ||
      manifest.productType !== 'IMAGE_SET' || manifest.publicationStatus !== 'NOT_PUBLISHED') {
    throw new Error('CREATIVE_IMAGE_BATCH_NOT_APPROVED');
  }

  let totalBytes = 0;
  const paths = (assetIds as string[]).map(assetId => {
    const resolved = resolveCreativeAsset(batchId, assetId, root);
    if (!resolved || resolved.asset.status !== 'APPROVED') throw new Error('CREATIVE_IMAGE_ASSET_NOT_APPROVED');
    const extension = path.extname(resolved.asset.originalName).toLowerCase();
    const expectedMime = extension === '.png' ? 'image/png'
      : extension === '.jpg' || extension === '.jpeg' ? 'image/jpeg' : '';
    if (!expectedMime || typeof resolved.asset.mimeType !== 'string' || resolved.asset.mimeType.toLowerCase() !== expectedMime ||
        !validateCreativeFileSignature(resolved.filePath, resolved.asset.originalName)) {
      throw new Error('CREATIVE_IMAGE_ASSET_INVALID');
    }
    const size = fs.statSync(resolved.filePath).size;
    if (size < 1 || size > 15 * 1024 * 1024) throw new Error('CREATIVE_IMAGE_ASSET_SIZE_INVALID');
    const checksum = crypto.createHash('sha256').update(fs.readFileSync(resolved.filePath)).digest('hex');
    if (typeof resolved.asset.sha256 !== 'string' || checksum !== resolved.asset.sha256) {
      throw new Error('CREATIVE_IMAGE_ASSET_CHECKSUM_INVALID');
    }
    totalBytes += size;
    if (totalBytes > 80 * 1024 * 1024) throw new Error('CREATIVE_IMAGE_SELECTION_TOO_LARGE');
    return resolved.filePath;
  });

  return paths;
}
