import { Router } from 'express';
import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { aiProviderManager } from '../../services/ai/aiProviderManager';
import { initialSocialBrands } from './initial-brands';
import {
  addPostMetric, approvePostingJob, createPostingDraft, regeneratePostingDraft,
  resolveUnknownDelivery, updatePostingDraft,
} from './posting.service';

const router = Router();
const prisma = new PrismaClient();
const ENGINE_ENABLED = () => String(process.env.SOCIAL_POSTING_ENGINE_ENABLED || '').toLowerCase() === 'true';

function slugify(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
}

function validPrice(value: unknown): number {
  const price = Number(value);
  if (!Number.isFinite(price) || price < 0 || price > 100000000) throw new Error('PRODUCT_PRICE_INVALID');
  return price;
}
function validateImageUrls(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 30) throw new Error('PRODUCT_IMAGE_URLS_INVALID');
  return value.map(item => {
    let url: URL;
    try { url = new URL(String(item)); } catch { throw new Error('PRODUCT_IMAGE_URLS_INVALID'); }
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('PRODUCT_IMAGE_URLS_INVALID');
    return url.toString();
  });
}

function evidenceList(value: unknown): string | null {
  if (value === undefined) return null;
  if (!Array.isArray(value) || value.length > 100) throw new Error('EVIDENCE_LIST_INVALID');
  const normalized = value.map((item: any) => ({
    text: String(item?.text || '').trim().slice(0, 1000),
    source: String(item?.source || '').trim().slice(0, 500),
    ...(item?.verifiedAt ? { verifiedAt: String(item.verifiedAt).slice(0, 40) } : {}),
  }));
  if (normalized.some(item => !item.text || !item.source)) throw new Error('EVIDENCE_REQUIRES_TEXT_AND_SOURCE');
  return JSON.stringify(normalized);
}

function sendError(res: any, error: any) {
  const message = String(error?.message || 'SOCIAL_POSTING_REQUEST_FAILED');
  const status = message.includes('NOT_FOUND') ? 404
    : message.includes('MISMATCH') || message.includes('IMMUTABLE') || message.includes('NOT_APPROVABLE') || message.includes('RECONCILIATION') ? 409
    : message === 'ENGINE_DISABLED' ? 503
    : message.includes('INVALID') || message.includes('REQUIRED') || message.includes('FUTURE') ? 400
    : 500;
  return res.status(status).json({ error: message });
}

router.get('/initial-brands', (_req, res) => res.json({ brands: initialSocialBrands }));
router.get('/providers', (_req, res) => res.json({ providers: aiProviderManager.getAvailableProviders(), order: process.env.AI_PROVIDER_ORDER || process.env.WEBSITE_AI_PROVIDER_ORDER || 'gemini,groq,ollama,openai', fallbackEnabled: String(process.env.AI_PROVIDER_FALLBACK_ENABLED ?? 'true').toLowerCase() === 'true' }));

router.get('/brands', async (req, res) => {
  const workspaceId = String(req.query.workspaceId || '');
  const brands = await prisma.socialBrand.findMany({
    where: workspaceId ? { workspaceId } : {},
    orderBy: { name: 'asc' },
    include: { products: { orderBy: { name: 'asc' } }, _count: { select: { jobs: true } } },
  });
  res.json({ brands });
});

router.post('/brands', async (req, res) => {
  try {
    const workspaceId = String(req.body?.workspaceId || '');
    const name = String(req.body?.name || '').trim().slice(0, 120);
    if (!workspaceId || name.length < 2) throw new Error('WORKSPACE_AND_BRAND_NAME_REQUIRED');
    const workspace = await prisma.socialWorkspace.findUnique({ where: { id: workspaceId }, select: { id: true } });
    if (!workspace) throw new Error('SOCIAL_WORKSPACE_NOT_FOUND');
    const slug = slugify(String(req.body?.slug || name));
    if (!slug) throw new Error('BRAND_SLUG_INVALID');
    const facts = evidenceList(req.body?.facts) ?? '[]';
    const verifiedClaims = evidenceList(req.body?.verifiedClaims) ?? '[]';
    const visualIdentity = req.body?.visualIdentity === undefined ? '{}' : JSON.stringify(req.body.visualIdentity);
    if (visualIdentity.length > 10000) throw new Error('VISUAL_IDENTITY_INVALID');
    const brand = await prisma.socialBrand.create({ data: { workspaceId, name, slug, facts, verifiedClaims,
      description: req.body?.description ? String(req.body.description).slice(0, 2000) : null,
      visualIdentity, targetAudience: req.body?.targetAudience ? String(req.body.targetAudience).slice(0, 500) : null,
      serviceRegion: req.body?.serviceRegion ? String(req.body.serviceRegion).slice(0, 300) : null,
      communicationTone: req.body?.communicationTone ? String(req.body.communicationTone).slice(0, 80) : 'neutro',
      timezone: req.body?.timezone ? String(req.body.timezone).slice(0, 100) : 'America/Sao_Paulo',
    } });
    return res.status(201).json({ brand });
  } catch (error) { return sendError(res, error); }
});

router.patch('/brands/:brandId', async (req, res) => {
  try {
    const current = await prisma.socialBrand.findUnique({ where: { id: req.params.brandId } });
    if (!current) throw new Error('SOCIAL_BRAND_NOT_FOUND');
    const data: any = {};
    if (req.body?.name !== undefined) data.name = String(req.body.name).trim().slice(0, 120);
    if (req.body?.slug !== undefined) data.slug = slugify(String(req.body.slug));
    if (req.body?.facts !== undefined) data.facts = evidenceList(req.body.facts);
    if (req.body?.verifiedClaims !== undefined) data.verifiedClaims = evidenceList(req.body.verifiedClaims);
    for (const field of ['description', 'targetAudience', 'serviceRegion', 'communicationTone', 'timezone'] as const) {
      if (req.body?.[field] !== undefined) data[field] = req.body[field] === null ? null : String(req.body[field]).trim().slice(0, field === 'description' ? 2000 : 500);
    }
    if (req.body?.visualIdentity !== undefined) {
      const value = JSON.stringify(req.body.visualIdentity);
      if (value.length > 10000) throw new Error('VISUAL_IDENTITY_INVALID');
      data.visualIdentity = value;
    }
    if (req.body?.publicationSettings !== undefined) {
      const settings = req.body.publicationSettings;
      if (!settings || typeof settings !== 'object' || (settings.postsPerDay !== undefined && (!Number.isInteger(settings.postsPerDay) || settings.postsPerDay < 0 || settings.postsPerDay > 12)) || (settings.times !== undefined && (!Array.isArray(settings.times) || settings.times.some((v: unknown) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))))) || (settings.weekdays !== undefined && (!Array.isArray(settings.weekdays) || settings.weekdays.some((v: unknown) => !Number.isInteger(v) || Number(v) < 1 || Number(v) > 7)))) throw new Error('PUBLICATION_SETTINGS_INVALID');
      data.publicationSettings = JSON.stringify(settings);
    }
    if (req.body?.active !== undefined) data.active = Boolean(req.body.active);
    const brand = await prisma.socialBrand.update({ where: { id: current.id }, data });
    return res.json({ brand });
  } catch (error) { return sendError(res, error); }
});

router.post('/brands/:brandId/campaigns', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const objective = String(req.body?.objective || '').trim();
  if (name.length < 2 || name.length > 160 || objective.length > 1000) return res.status(400).json({ error: 'CAMPAIGN_DETAILS_INVALID' });
  const campaign = { id: crypto.randomUUID(), name, objective, startedAt: new Date().toISOString(), status: 'RECORDED' };
  const brand = await prisma.socialBrand.findUnique({ where: { id: req.params.brandId } });
  if (!brand) return res.status(404).json({ error: 'SOCIAL_BRAND_NOT_FOUND' });
  let history: any[] = [];
  try { const parsed = JSON.parse(brand.campaignHistory || '[]'); if (Array.isArray(parsed)) history = parsed; } catch {}
  history.push(campaign);
  const updated = await prisma.socialBrand.update({ where: { id: brand.id }, data: { campaignHistory: JSON.stringify(history.slice(-200)) } });
  return res.status(201).json({ campaign, brandId: updated.id });
});

router.delete('/brands/:brandId', async (req, res) => {
  const brand = await prisma.socialBrand.update({ where: { id: req.params.brandId }, data: { active: false } }).catch(() => null);
  if (!brand) return res.status(404).json({ error: 'SOCIAL_BRAND_NOT_FOUND' });
  return res.json({ brand, deleted: false, active: false });
});

router.get('/brands/:brandId/products', async (req, res) => {
  const products = await prisma.socialProduct.findMany({ where: { brandId: req.params.brandId }, orderBy: { name: 'asc' } });
  res.json({ products });
});

router.post('/brands/:brandId/products', async (req, res) => {
  try {
    const brand = await prisma.socialBrand.findUnique({ where: { id: req.params.brandId } });
    if (!brand?.active) throw new Error('SOCIAL_BRAND_NOT_FOUND');
    const name = String(req.body?.name || '').trim().slice(0, 120);
    if (name.length < 2) throw new Error('PRODUCT_NAME_REQUIRED');
    const slug = slugify(String(req.body?.slug || name));
    const product = await prisma.socialProduct.create({ data: {
      brandId: brand.id, name, slug,
      description: req.body?.description ? String(req.body.description).slice(0, 2000) : null,
      catalogProductId: req.body?.catalogProductId ? String(req.body.catalogProductId) : null,
      facts: evidenceList(req.body?.facts) ?? '[]',
      verifiedClaims: evidenceList(req.body?.verifiedClaims) ?? '[]',
      imageUrls: JSON.stringify(validateImageUrls(req.body?.imageUrls)),
      price: req.body?.price === undefined || req.body.price === null ? null : validPrice(req.body.price),
      audience: req.body?.audience ? String(req.body.audience).slice(0, 500) : null,
      campaignLabel: req.body?.campaignLabel ? String(req.body.campaignLabel).slice(0, 160) : null,
    } });
    return res.status(201).json({ product });
  } catch (error) { return sendError(res, error); }
});

router.patch('/products/:productId', async (req, res) => {
  try {
    const current = await prisma.socialProduct.findUnique({ where: { id: req.params.productId } });
    if (!current) throw new Error('SOCIAL_PRODUCT_NOT_FOUND');
    const data: any = {};
    for (const field of ['name', 'description', 'slug', 'catalogProductId'] as const) {
      if (req.body?.[field] !== undefined) data[field] = req.body[field] === null ? null : String(req.body[field]).trim();
    }
    if (data.name !== undefined) data.name = data.name.slice(0, 120);
    if (data.slug !== undefined) data.slug = slugify(data.slug);
    if (data.description !== undefined && data.description !== null) data.description = data.description.slice(0, 2000);
    if (req.body?.facts !== undefined) data.facts = evidenceList(req.body.facts);
    if (req.body?.verifiedClaims !== undefined) data.verifiedClaims = evidenceList(req.body.verifiedClaims);
    if (req.body?.imageUrls !== undefined) data.imageUrls = JSON.stringify(validateImageUrls(req.body.imageUrls));
    if (req.body?.price !== undefined) data.price = req.body.price === null ? null : validPrice(req.body.price);
    for (const field of ['audience', 'campaignLabel'] as const) if (req.body?.[field] !== undefined) data[field] = req.body[field] === null ? null : String(req.body[field]).trim().slice(0, field === 'audience' ? 500 : 160);
    if (req.body?.active !== undefined) data.active = Boolean(req.body.active);
    const product = await prisma.socialProduct.update({ where: { id: current.id }, data });
    return res.json({ product });
  } catch (error) { return sendError(res, error); }
});

router.delete('/products/:productId', async (req, res) => {
  const product = await prisma.socialProduct.update({ where: { id: req.params.productId }, data: { active: false } }).catch(() => null);
  if (!product) return res.status(404).json({ error: 'SOCIAL_PRODUCT_NOT_FOUND' });
  return res.json({ product, deleted: false, active: false });
});

router.post('/accounts/stub', async (req, res) => {
  const workspaceId = String(req.body?.workspaceId || '');
  const platform = String(req.body?.platform || '').toUpperCase();
  if (!['LINKEDIN', 'WHATSAPP'].includes(platform)) return res.status(400).json({ error: 'Only LinkedIn and WhatsApp integration stubs can be created here.' });
  const workspace = await prisma.socialWorkspace.findUnique({ where: { id: workspaceId }, select: { id: true } });
  if (!workspace) return res.status(404).json({ error: 'SOCIAL_WORKSPACE_NOT_FOUND' });
  const externalId = `integration-required:${platform.toLowerCase()}`;
  const account = await prisma.socialAccount.upsert({
    where: { workspaceId_platform_externalId: { workspaceId, platform, externalId } },
    create: { workspaceId, platform, externalId, accountName: platform, status: 'INTEGRATION_REQUIRED' },
    update: { status: 'INTEGRATION_REQUIRED', accessTokenEncrypted: null, refreshTokenEncrypted: null },
    select: { id: true, workspaceId: true, platform: true, externalId: true, accountName: true, status: true },
  });
  return res.status(201).json({ account, status: 'INTEGRATION_REQUIRED' });
});

router.get('/jobs', async (req, res) => {
  const where: any = {};
  if (req.query.brandId) where.brandId = String(req.query.brandId);
  if (req.query.status) where.status = String(req.query.status);
  if (req.query.socialAccountId) where.socialAccountId = String(req.query.socialAccountId);
  const jobs = await prisma.socialPostJob.findMany({ where, include: { post: { include: { logs: { orderBy: { createdAt: 'desc' }, take: 20 } } }, metrics: { orderBy: { observedAt: 'desc' }, take: 50 }, brand: true, product: true, socialAccount: { select: { id: true, platform: true, accountName: true, externalId: true, status: true } } }, orderBy: { createdAt: 'desc' }, take: 100 });
  res.json({ jobs });
});

router.post('/jobs', async (req, res) => {
  try {
    const socialAccountId = String(req.body?.socialAccountId || '').trim();
    const idempotencyKey = String(req.header('idempotency-key') || req.body?.idempotencyKey || '').trim();
    if (!socialAccountId) throw new Error('SOCIAL_ACCOUNT_ID_REQUIRED');
    if (idempotencyKey.length < 8 || idempotencyKey.length > 180) throw new Error('IDEMPOTENCY_KEY_REQUIRED');
    const scheduledFor = req.body?.scheduledFor ? new Date(req.body.scheduledFor) : null;
    if (scheduledFor && Number.isNaN(scheduledFor.getTime())) throw new Error('SCHEDULED_FOR_INVALID');
    const result = await createPostingDraft({ ...req.body, socialAccountId, idempotencyKey, scheduledFor });
    return res.status(result.reused ? 200 : 201).json(result);
  } catch (error) { return sendError(res, error); }
});

router.patch('/jobs/:jobId/draft', async (req, res) => {
  try {
    const scheduledFor = req.body?.scheduledFor === undefined ? undefined : req.body.scheduledFor === null ? null : new Date(req.body.scheduledFor);
    if (scheduledFor && Number.isNaN(scheduledFor.getTime())) throw new Error('SCHEDULED_FOR_INVALID');
    const job = await updatePostingDraft(req.params.jobId, { ...req.body, scheduledFor });
    return res.json({ job });
  } catch (error) { return sendError(res, error); }
});

router.post('/jobs/:jobId/generate', async (req, res) => {
  if (!ENGINE_ENABLED()) return res.status(503).json({ error: 'ENGINE_DISABLED' });
  try { return res.json({ job: await regeneratePostingDraft(req.params.jobId) }); }
  catch (error) { return sendError(res, error); }
});

router.post('/jobs/:jobId/approve', async (req, res) => {
  if (!ENGINE_ENABLED()) return res.status(503).json({ error: 'ENGINE_DISABLED' });
  try {
    const approvedBy = String(req.body?.approvedBy || req.header('x-approver-name') || '').trim();
    return res.json({ job: await approvePostingJob(req.params.jobId, approvedBy) });
  } catch (error) { return sendError(res, error); }
});

router.post('/jobs/:jobId/metrics', async (req, res) => {
  try {
    const metric = await addPostMetric({ jobId: req.params.jobId, metric: String(req.body?.metric || '').toUpperCase(), value: Number(req.body?.value), source: String(req.body?.source || '') });
    return res.status(201).json({ metric });
  } catch (error) { return sendError(res, error); }
});

router.post('/jobs/:jobId/reconcile', async (req, res) => {
  try {
    const delivered = req.body?.delivered;
    if (typeof delivered !== 'boolean') throw new Error('RECONCILIATION_OUTCOME_REQUIRED');
    const result = await resolveUnknownDelivery({
      jobId: req.params.jobId, delivered, evidence: String(req.body?.evidence || ''),
      externalPostId: req.body?.externalPostId ? String(req.body.externalPostId) : undefined,
      publishedUrl: req.body?.publishedUrl ? String(req.body.publishedUrl) : undefined,
    });
    return res.json(result);
  } catch (error) { return sendError(res, error); }
});

export default router;
