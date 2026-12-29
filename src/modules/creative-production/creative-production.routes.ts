import { Router, Request, Response } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { adminAuthorization, rateLimit } from '../../middlewares/security';
import { creativeStorageRoot, listCreativeBatches, listCreativeCatalog, reviewCreativeBatch, resolveCreativeAsset, storeCreativeBatch, validateCreativeFileSignature, validateCreativeProductType, CreativeProductType } from './creative-production.service';

const router = Router();
const incomingRoot = path.join(creativeStorageRoot(), '.incoming');

function prepareUploadDirectory(req: Request, _res: Response, next: (error?: Error) => void) {
  try {
    const directory = path.join(incomingRoot, randomUUID());
    fs.mkdirSync(directory, { recursive: true });
    (req as Request & { creativeUploadDir?: string }).creativeUploadDir = directory;
    next();
  } catch (error) { next(error as Error); }
}

const allowedMimeByExtension: Record<string, string[]> = {
  '.png': ['image/png'], '.jpg': ['image/jpeg'], '.jpeg': ['image/jpeg'], '.webp': ['image/webp'],
  '.mp4': ['video/mp4'], '.mov': ['video/quicktime'], '.webm': ['video/webm'],
  '.pdf': ['application/pdf'], '.epub': ['application/epub+zip', 'application/octet-stream'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/octet-stream'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream'],
  '.md': ['text/markdown', 'text/plain', 'application/octet-stream'], '.txt': ['text/plain'],
  '.zip': ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
  '.mp3': ['audio/mpeg'], '.wav': ['audio/wav', 'audio/x-wav'],
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, callback) => callback(null, (req as Request & { creativeUploadDir?: string }).creativeUploadDir || incomingRoot),
    filename: (_req, file, callback) => callback(null, randomUUID() + path.extname(file.originalname).toLowerCase()),
  }),
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const allowed = allowedMimeByExtension[extension];
    if (!allowed || !allowed.includes(file.mimetype)) return callback(new Error('CREATIVE_FILE_TYPE_NOT_ALLOWED'));
    callback(null, true);
  },
  limits: { fileSize: 25 * 1024 * 1024, files: 10, fields: 8, fieldSize: 16 * 1024 },
});

router.use(adminAuthorization);
router.use(rateLimit({ name: 'creative-production', windowMs: 60_000, limit: 20 }));

router.get('/status', (_req: Request, res: Response) => res.json({
  module: 'creative-production',
  provider: 'MUSE_EXTERNAL_HANDOFF',
  status: 'READY_FOR_MANUAL_OR_AGENT_HANDOFF',
  supportedProductTypes: ['VIDEO', 'IMAGE_SET', 'EBOOK', 'COLORING_BOOK', 'PLANNER', 'BOOK', 'OTHER'],
  maxFilesPerBatch: 10,
  maxFileSizeBytes: 25 * 1024 * 1024,
  maxBatchSizeBytes: 250 * 1024 * 1024,
  publicationEnabled: false,
  note: 'Muse API automation is not assumed. Import receives files produced by Muse and keeps them in review; no external publication occurs.',
}));

router.get('/batches', (_req: Request, res: Response) => res.json({ batches: listCreativeBatches() }));

router.get('/catalog', (req: Request, res: Response) => {
  const status = String(req.query.status || '').trim().toUpperCase();
  const productType = String(req.query.productType || '').trim().toUpperCase();
  const query = String(req.query.q || '').trim().slice(0, 120);
  const allowedStatuses = ['REVIEW_REQUIRED', 'APPROVED', 'REJECTED'];
  const allowedTypes = ['VIDEO', 'IMAGE_SET', 'EBOOK', 'COLORING_BOOK', 'PLANNER', 'BOOK', 'OTHER'];
  if (status && !allowedStatuses.includes(status)) return res.status(400).json({ success: false, error: 'CREATIVE_CATALOG_STATUS_INVALID' });
  if (productType && !allowedTypes.includes(productType)) return res.status(400).json({ success: false, error: 'CREATIVE_CATALOG_TYPE_INVALID' });
  return res.json({ items: listCreativeCatalog({ status, productType, query }) });
});

router.patch('/batches/:batchId/review', (req: Request, res: Response) => {
  try {
    const batch = reviewCreativeBatch(req.params.batchId, {
      decision: req.body?.decision,
      reviewer: req.body?.reviewer,
      reason: req.body?.reason,
    });
    if (!batch) return res.status(404).json({ success: false, error: 'CREATIVE_BATCH_NOT_FOUND' });
    return res.json({ success: true, batch, publicationStatus: 'NOT_PUBLISHED' });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'CREATIVE_REVIEW_FAILED';
    if (code === 'CREATIVE_REVIEW_DECISION_INVALID' || code === 'CREATIVE_REVIEWER_REQUIRED' || code === 'CREATIVE_REVIEW_REASON_REQUIRED') {
      return res.status(400).json({ success: false, error: code });
    }
    if (code === 'CREATIVE_BATCH_NOT_REVIEWABLE') return res.status(409).json({ success: false, error: code });
    return res.status(500).json({ success: false, error: 'CREATIVE_REVIEW_FAILED' });
  }
});

router.post('/intake', prepareUploadDirectory, upload.array('files', 10), async (req: Request, res: Response) => {
  const files = (req.files || []) as Express.Multer.File[];
  try {
    if (!files.length) return res.status(400).json({ success: false, error: 'CREATIVE_FILES_REQUIRED' });
    const title = String(req.body?.title || '').trim();
    const productType = String(req.body?.productType || '').trim().toUpperCase() as CreativeProductType;
    if (!title) return res.status(400).json({ success: false, error: 'CREATIVE_TITLE_REQUIRED' });
    if (!validateCreativeProductType(productType)) return res.status(400).json({ success: false, error: 'CREATIVE_PRODUCT_TYPE_INVALID' });
    if (files.some(file => !validateCreativeFileSignature(file.path, file.originalname))) {
      return res.status(415).json({ success: false, error: 'CREATIVE_FILE_SIGNATURE_INVALID' });
    }
    const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > 250 * 1024 * 1024) return res.status(413).json({ success: false, error: 'CREATIVE_BATCH_TOO_LARGE' });

    const manifest = await storeCreativeBatch({
      title,
      productType,
      description: String(req.body?.description || ''),
      source: String(req.body?.source || 'MUSE'),
      files,
    });
    return res.status(201).json({ success: true, batch: manifest, publicationStatus: 'NOT_PUBLISHED' });
  } catch (error) {
    return res.status(500).json({ success: false, error: error instanceof Error ? error.message : 'CREATIVE_INTAKE_FAILED' });
  } finally {
    const directory = (req as Request & { creativeUploadDir?: string }).creativeUploadDir;
    if (directory) { try { fs.rmSync(directory, { recursive: true, force: true }); } catch { /* best-effort temporary cleanup */ } }
  }
});

router.get('/batches/:batchId/assets/:assetId/download', (req: Request, res: Response) => {
  const resolved = resolveCreativeAsset(req.params.batchId, req.params.assetId);
  if (!resolved) return res.status(404).json({ success: false, error: 'CREATIVE_ASSET_NOT_FOUND' });
  res.download(resolved.filePath, resolved.asset.originalName);
});

router.use((error: any, req: Request, res: Response, _next: any) => {
  const directory = (req as Request & { creativeUploadDir?: string }).creativeUploadDir;
  if (directory) { try { fs.rmSync(directory, { recursive: true, force: true }); } catch { /* best-effort temporary cleanup */ } }
  if (error instanceof multer.MulterError) {
    const status = error.code === 'LIMIT_FILE_SIZE' || error.code === 'LIMIT_FILE_COUNT' ? 413 : 400;
    return res.status(status).json({ success: false, error: 'CREATIVE_UPLOAD_REJECTED', code: error.code });
  }
  if (error?.message === 'CREATIVE_FILE_TYPE_NOT_ALLOWED') return res.status(415).json({ success: false, error: 'CREATIVE_FILE_TYPE_NOT_ALLOWED' });
  return res.status(500).json({ success: false, error: 'CREATIVE_UPLOAD_FAILED' });
});

export default router;
