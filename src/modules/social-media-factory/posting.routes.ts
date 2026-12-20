import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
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
    const brand = await prisma.socialBrand.create({ data: { workspaceId, name, slug, facts, verifiedClaims } });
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
    if (req.body?.active !== undefined) data.active = Boolean(req.body.active);
    const brand = await prisma.socialBrand.update({ where: { id: current.id }, data });
    return res.json({ brand });
  } catch (error) { return sendError(res, error); }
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
  const jobs = await prisma.socialPostJob.findMany({ where, include: { post: true, brand: true, product: true, socialAccount: { select: { id: true, platform: true, accountName: true, externalId: true, status: true } } }, orderBy: { createdAt: 'desc' }, take: 100 });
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
