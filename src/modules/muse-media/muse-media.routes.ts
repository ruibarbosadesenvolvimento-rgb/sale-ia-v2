import { Router, Request, Response } from 'express';
import OpenAI from 'openai';
import axios from 'axios';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { adminAuthorization, rateLimit } from '../../middlewares/security';
import { creativeStorageRoot, storeCreativeBatch } from '../creative-production/creative-production.service';

const router = Router();
const baseURL = () => (process.env.META_MODEL_API_BASE_URL || 'https://api.meta.ai/v1').replace(/\/+$/, '');
const enabled = () => String(process.env.MUSE_MEDIA_GENERATION_ENABLED || '').toLowerCase() === 'true';
const apiKey = () => process.env.META_MODEL_API_KEY || '';
const safeError = (error: unknown) => {
  if (axios.isAxiosError(error)) return { status: error.response?.status || 502, code: 'META_MEDIA_PROVIDER_ERROR' };
  if (error instanceof Error && error.message === 'MUSE_MEDIA_NOT_CONFIGURED') return { status: 503, code: error.message };
  return { status: 502, code: 'MUSE_MEDIA_PROVIDER_ERROR' };
};
function assertConfigured() {
  if (!enabled() || !apiKey()) throw new Error('MUSE_MEDIA_NOT_CONFIGURED');
}
function validateSpend(req: Request, estimatedUsd: number): boolean {
  const confirmed = req.body?.confirmSpend === true;
  const ceiling = Number(req.body?.maxCostUsd);
  return confirmed && Number.isFinite(ceiling) && ceiling >= estimatedUsd;
}

router.use(adminAuthorization);
router.use(rateLimit({ name: 'muse-media-generation', windowMs: 60_000, limit: 5 }));

router.get('/status', (_req, res) => res.json({
  enabled: enabled() && Boolean(apiKey()),
  configured: Boolean(apiKey()),
  imageModel: 'muse-image-2.0',
  videoModel: 'muse-video-2.0',
  imageEstimatedUsd: 0.01,
  videoEstimatedUsdPerSecond: 0.08,
  requiresPerRequestSpendConfirmation: true,
  storesImagesPrivatelyForReview: true,
  publishesExternally: false,
}));

router.post('/images/generate', async (req: Request, res: Response) => {
  const prompt = String(req.body?.prompt || '').trim().slice(0, 12000);
  const n = Number(req.body?.n ?? 1);
  const size = String(req.body?.size || '1024x1024');
  const format = String(req.body?.output_format || 'webp');
  const title = String(req.body?.title || 'Muse image generation').trim().slice(0, 180);
  const estimatedUsd = n * 0.01;
  if (!prompt) return res.status(400).json({ success: false, error: 'MUSE_PROMPT_REQUIRED' });
  if (!Number.isInteger(n) || n < 1 || n > 4) return res.status(400).json({ success: false, error: 'MUSE_IMAGE_COUNT_INVALID' });
  if (!/^\d{3,4}x\d{3,4}$/.test(size)) return res.status(400).json({ success: false, error: 'MUSE_IMAGE_SIZE_INVALID' });
  if (!['webp', 'png', 'jpeg'].includes(format)) return res.status(400).json({ success: false, error: 'MUSE_IMAGE_FORMAT_INVALID' });
  if (!validateSpend(req, estimatedUsd)) return res.status(428).json({ success: false, error: 'MUSE_SPEND_CONFIRMATION_REQUIRED', estimatedUsd });
  let tempDir = '';
  try {
    assertConfigured();
    const client = new OpenAI({ apiKey: apiKey(), baseURL: baseURL(), timeout: 120_000, maxRetries: 0 });
    const generated = await client.images.generate({ model: 'muse-image-2.0', prompt, n, size, output_format: format as 'webp' | 'png' | 'jpeg', response_format: 'b64_json' });
    const data = generated.data || [];
    if (!data.length || data.some(item => !item.b64_json)) throw new Error('MUSE_IMAGE_RESPONSE_INVALID');
    fs.mkdirSync(creativeStorageRoot(), { recursive: true });
    tempDir = fs.mkdtempSync(path.join(creativeStorageRoot(), '.incoming-muse-image-'));
    const extension = format === 'jpeg' ? '.jpg' : format === 'png' ? '.png' : '.webp';
    const files = data.map((item, index) => {
      const filePath = path.join(tempDir, randomUUID() + extension);
      fs.writeFileSync(filePath, Buffer.from(item.b64_json!, 'base64'), { flag: 'wx' });
      return { path: filePath, originalname: `muse-image-${index + 1}${extension}`, mimetype: format === 'jpeg' ? 'image/jpeg' : `image/${format}`, size: fs.statSync(filePath).size };
    });
    const batch = await storeCreativeBatch({ title, productType: 'IMAGE_SET', description: prompt, source: 'META_MUSE_API', files });
    return res.status(201).json({ success: true, batch, estimatedUsd, publicationStatus: 'NOT_PUBLISHED' });
  } catch (error) {
    const safe = safeError(error);
    return res.status(safe.status).json({ success: false, error: safe.code });
  } finally {
    if (tempDir) { try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
});

router.post('/videos', async (req: Request, res: Response) => {
  const prompt = String(req.body?.prompt || '').trim().slice(0, 12000);
  const duration = Number(req.body?.duration ?? 10);
  const ratio = String(req.body?.ratio || '16:9');
  const title = String(req.body?.title || 'Muse video generation').trim().slice(0, 180);
  const estimatedUsd = duration * 0.08;
  if (!prompt) return res.status(400).json({ success: false, error: 'MUSE_PROMPT_REQUIRED' });
  if (!Number.isInteger(duration) || duration < 4 || duration > 30) return res.status(400).json({ success: false, error: 'MUSE_VIDEO_DURATION_INVALID' });
  if (!['16:9', '9:16', '4:3', '3:4', '1:1', '21:9'].includes(ratio)) return res.status(400).json({ success: false, error: 'MUSE_VIDEO_RATIO_INVALID' });
  if (!validateSpend(req, estimatedUsd)) return res.status(428).json({ success: false, error: 'MUSE_SPEND_CONFIRMATION_REQUIRED', estimatedUsd });
  try {
    assertConfigured();
    const response = await axios.post(`${baseURL()}/videos`, { model: 'muse-video-2.0', prompt, duration, ratio }, {
      headers: { Authorization: `Bearer ${apiKey()}`, 'Content-Type': 'application/json' },
      timeout: 30_000,
      maxBodyLength: 1_000_000,
    });
    return res.status(202).json({ success: true, job: response.data, title, estimatedUsd, note: 'Job assíncrono da Meta. Consulte o status e baixe o MP4 quando concluído; importe-o no catálogo para revisão.' });
  } catch (error) {
    const safe = safeError(error);
    return res.status(safe.status).json({ success: false, error: safe.code });
  }
});

router.get('/videos/:videoId', async (req: Request, res: Response) => {
  if (!/^video_[A-Za-z0-9_-]+$/.test(req.params.videoId)) return res.status(400).json({ success: false, error: 'MUSE_VIDEO_ID_INVALID' });
  try {
    assertConfigured();
    const response = await axios.get(`${baseURL()}/videos/${encodeURIComponent(req.params.videoId)}`, {
      headers: { Authorization: `Bearer ${apiKey()}` }, timeout: 20_000,
    });
    return res.json({ success: true, job: response.data });
  } catch (error) {
    const safe = safeError(error);
    return res.status(safe.status).json({ success: false, error: safe.code });
  }
});

router.get('/videos/:videoId/content', async (req: Request, res: Response) => {
  if (!/^video_[A-Za-z0-9_-]+$/.test(req.params.videoId)) return res.status(400).json({ success: false, error: 'MUSE_VIDEO_ID_INVALID' });
  try {
    assertConfigured();
    const headers = { Authorization: `Bearer ${apiKey()}` };
    const job = await axios.get(`${baseURL()}/videos/${encodeURIComponent(req.params.videoId)}`, {
      headers, timeout: 20_000,
    });
    const status = String(job.data?.status || '').toLowerCase();
    if (status !== 'completed') {
      return res.status(409).json({
        success: false,
        error: status === 'failed' ? 'MUSE_VIDEO_GENERATION_FAILED' : 'MUSE_VIDEO_NOT_READY',
        status: status || 'unknown',
      });
    }
    const response = await axios.get(`${baseURL()}/videos/${encodeURIComponent(req.params.videoId)}/content`, {
      headers, responseType: 'stream', timeout: 60_000,
    });
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.videoId}.mp4"`);
    response.data.pipe(res);
    response.data.on('error', () => { if (!res.headersSent) res.status(502).json({ success: false, error: 'MUSE_VIDEO_DOWNLOAD_FAILED' }); else res.destroy(); });
  } catch (error) {
    const safe = safeError(error);
    return res.status(safe.status).json({ success: false, error: safe.code });
  }
});

export default router;
