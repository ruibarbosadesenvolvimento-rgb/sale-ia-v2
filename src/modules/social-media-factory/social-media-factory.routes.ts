import { generateVideoForPost } from './videoGeneration.service';
import { Router, Request, Response, NextFunction } from 'express';
import { PrismaClient } from '@prisma/client';
import { aiProviderManager } from '../../services/ai/aiProviderManager';
import { generateCreative } from './creative-generator';
import crypto from 'node:crypto';
import { createSocialAuthorizationUrl, socialOAuthConfigurationStatus } from './social-media-factory.oauth';
import { publishQueuedSocialPost } from './social-media-factory.service';
import { isVideoRendererAvailable } from './social-media-factory.automation';
import { getSocialPublisher } from './publisher.registry';
import socialPostingRoutes from './posting.routes';

const router = Router();
const prisma = new PrismaClient();
const PLATFORMS = ['INSTAGRAM', 'FACEBOOK', 'TIKTOK', 'YOUTUBE', 'GOOGLE_BUSINESS', 'PINTEREST'] as const;
type Platform = typeof PLATFORMS[number];

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.SALE_IA_ADMIN_KEY;
  if (!expected) return res.status(503).json({ error: 'SALE_IA_ADMIN_KEY não configurada no servidor.' });
  const provided = req.header('x-sale-ia-admin-key') || req.header('authorization')?.replace(/^Bearer\s+/i, '');
  const providedBuffer = Buffer.from(provided || '');
  const expectedBuffer = Buffer.from(expected);
  if (!provided || providedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(providedBuffer, expectedBuffer)) {
    return res.status(401).json({ error: 'Acesso não autorizado.' });
  }
  next();
}
router.use(requireAdmin);
router.use('/posting', socialPostingRoutes);

function normalizePlatform(value: unknown): Platform | null {
  const normalized = String(value || '').trim().toUpperCase().replace(/[ -]/g, '_');
  return PLATFORMS.includes(normalized as Platform) ? normalized as Platform : null;
}
function slugify(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
}
function safeJson(value: unknown) {
  try { return JSON.stringify(value ?? null); } catch { return 'null'; }
}

router.get('/status', async (_req, res) => {
  const [workspaces, posts, scheduled, published, failed, deliveryUnknown, completedAutomationRuns] = await Promise.all([
    prisma.socialWorkspace.count(), prisma.socialPost.count(),
    prisma.socialPost.count({ where: { status: 'SCHEDULED' } }),
    prisma.socialPost.count({ where: { status: 'PUBLISHED' } }),
    prisma.socialPost.count({ where: { status: { in: ['FAILED', 'INTEGRATION_REQUIRED'] } } }),
    prisma.socialPost.count({ where: { status: 'DELIVERY_UNKNOWN' } }),
    prisma.socialAutomationRun.count({ where: { status: 'COMPLETED' } }),
  ]);
  res.json({
    module: 'Social Media Factory IA', status: 'READY_FOR_CONFIGURATION',
    platforms: PLATFORMS.map(platform => {
      const adapter = getSocialPublisher(platform);
      return { platform, adapter: adapter?.integration || 'REQUIRED', oauthRequired: true };
    }),
    metrics: { workspaces, posts, scheduled, published, failed, deliveryUnknown, completedAutomationRuns },
    aiConfigured: aiProviderManager.getAvailableProviders().some(provider => provider.available),
    aiProviders: aiProviderManager.getAvailableProviders(),
    oauth: socialOAuthConfigurationStatus(),
    schedulerEnabled: String(process.env.SOCIAL_MEDIA_FACTORY_ENABLED).toLowerCase() === 'true',
    note: 'Publicação real só ocorre após configurar credenciais e adaptador oficial da plataforma.'
  });
});

router.get('/platforms', (_req, res) => res.json({ platforms: PLATFORMS }));

router.get('/workspaces', async (_req, res) => {
  const workspaces = await prisma.socialWorkspace.findMany({
    orderBy: { updatedAt: 'desc' },
    include: { accounts: { select: { id: true, platform: true, accountName: true, externalId: true, status: true, scopes: true, platformMetadata: true, lastCheckedAt: true, lastError: true } },
      _count: { select: { posts: true } } }
  });
  res.json({ workspaces });
});

router.post('/workspaces', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (name.length < 2 || name.length > 120) return res.status(400).json({ error: 'Informe um nome entre 2 e 120 caracteres.' });
  const baseSlug = slugify(String(req.body?.slug || name));
  if (!baseSlug) return res.status(400).json({ error: 'Nome/slug inválido.' });
  let slug = baseSlug;
  for (let i = 2; await prisma.socialWorkspace.findUnique({ where: { slug } }); i++) slug = baseSlug.slice(0, 64) + '-' + i;
  const workspace = await prisma.socialWorkspace.create({ data: {
    name, slug, niche: req.body?.niche ? String(req.body.niche).slice(0, 160) : null,
    timezone: String(req.body?.timezone || 'America/Sao_Paulo'),
    accounts: { create: PLATFORMS.map(platform => ({ platform, status: 'NOT_CONFIGURED' })) }
  }, include: { accounts: true } });
  res.status(201).json({ workspace });
});

router.patch('/accounts/:accountId/target', async (req, res) => {
  const account = await prisma.socialAccount.findUnique({ where: { id: req.params.accountId }, include: { workspace: true } });
  if (!account || !account.workspace.active) return res.status(404).json({ error: 'Conta social ou projeto não encontrado.' });
  if (!['AUTHORIZED', 'CONNECTED', 'AVAILABLE'].includes(account.status) || !account.accessTokenEncrypted) return res.status(409).json({ error: 'Autorize a conta OAuth antes de configurar o destino.' });
  const externalId = String(req.body?.externalId || '').trim();
  if (account.platform === 'GOOGLE_BUSINESS' && !/^accounts\/[^/]+\/locations\/[^/]+$/.test(externalId)) {
    return res.status(400).json({ error: 'Use o caminho completo accounts/{accountId}/locations/{locationId} do Google Business Profile.' });
  }
  if (account.platform === 'PINTEREST' && !externalId) return res.status(400).json({ error: 'O nome de usuário Pinterest não pode ficar vazio.' });
  const metadata: Record<string, string> = {};
  if (account.platform === 'PINTEREST') {
    const boardId = String(req.body?.boardId || '').trim();
    if (!boardId) return res.status(400).json({ error: 'Informe o ID do board do Pinterest para criar Pins.' });
    metadata.boardId = boardId;
  }
  if (account.platform !== 'GOOGLE_BUSINESS' && account.platform !== 'PINTEREST') return res.status(400).json({ error: 'Esta plataforma obtém o destino automaticamente no OAuth.' });
  const updated = await prisma.socialAccount.update({ where: { id: account.id }, data: {
    externalId, accountName: req.body?.accountName ? String(req.body.accountName).slice(0, 160) : account.accountName,
    platformMetadata: Object.keys(metadata).length ? JSON.stringify(metadata) : account.platformMetadata,
    status: account.status === 'AVAILABLE' ? 'AVAILABLE' : 'CONNECTED', lastError: null, lastCheckedAt: new Date()
  }, select: { id: true, platform: true, accountName: true, externalId: true, status: true, platformMetadata: true } });
  res.json({ account: updated });
});

router.patch('/workspaces/:workspaceId/automation', async (req, res) => {
  const workspace = await prisma.socialWorkspace.findUnique({ where: { id: req.params.workspaceId } });
  if (!workspace) return res.status(404).json({ error: 'Projeto não encontrado.' });
  const current = (() => { try { return JSON.parse(workspace.settings || '{}'); } catch { return {}; } })();
  const autoGenerateEnabled = typeof req.body?.autoGenerateEnabled === 'boolean' ? req.body.autoGenerateEnabled : current.autoGenerateEnabled === true;
  const autoPublishEnabled = typeof req.body?.autoPublishEnabled === 'boolean' ? req.body.autoPublishEnabled : current.autoPublishEnabled === true;
  const requestedPlatforms = req.body?.autoPublishPlatforms;
  const autoPublishPlatforms = Array.isArray(requestedPlatforms)
    ? [...new Set(requestedPlatforms.map((value: unknown) => String(value).trim().toUpperCase()).filter((value: string) => (PLATFORMS as readonly string[]).includes(value)))]
    : Array.isArray(current.autoPublishPlatforms) ? current.autoPublishPlatforms.filter((value: unknown) => (PLATFORMS as readonly string[]).includes(String(value))) : [...PLATFORMS];
  if (Array.isArray(requestedPlatforms) && autoPublishPlatforms.length !== requestedPlatforms.length) return res.status(400).json({ error: 'AUTO_PUBLISH_PLATFORMS_INVALID' });
  if (autoGenerateEnabled && autoPublishPlatforms.length === 0) return res.status(400).json({ error: 'AUTO_PUBLISH_PLATFORMS_REQUIRED' });
  if (autoPublishEnabled && !autoGenerateEnabled) return res.status(400).json({ error: 'Ative a geração automática antes de ativar a publicação automática.' });
  if (autoGenerateEnabled && !aiProviderManager.getAvailableProviders().some(provider => provider.available && provider.enabled !== false)) return res.status(409).json({ error: 'Configure ao menos um provedor de IA disponível (Gemini, Groq, Ollama, Qwen ou OpenAI) antes de ativar a geração automática.' });
  if (autoPublishEnabled) {
    for (const platform of autoPublishPlatforms) {
      const accounts = await prisma.socialAccount.findMany({ where: { workspaceId: workspace.id, platform, status: { in: ['CONNECTED', 'AUTHORIZED'] }, accessTokenEncrypted: { not: null } } });
      if (accounts.length !== 1) return res.status(409).json({ error: platform + ': conecte exatamente uma conta autorizada neste projeto antes de ativar a publicação automática.' });
      const account = accounts[0];
      if (!account.externalId) return res.status(409).json({ error: platform + ': a conta autorizada ainda não tem um destino identificado.' });
      if (platform === 'GOOGLE_BUSINESS' && !/^accounts\/[^/]+\/locations\/[^/]+$/.test(account.externalId || '')) return res.status(409).json({ error: 'Configure o destino de localização do Google Business antes de ativar a publicação automática.' });
      if (platform === 'PINTEREST') {
        let metadata: any = {};
        try { metadata = JSON.parse(account.platformMetadata || '{}'); } catch {}
        if (!metadata.boardId) return res.status(409).json({ error: 'Configure o board do Pinterest antes de ativar a publicação automática.' });
      }
    }
    const needsImage = autoPublishPlatforms.some(platform => ['INSTAGRAM', 'PINTEREST'].includes(platform));
    const needsVideo = autoPublishPlatforms.some(platform => ['TIKTOK', 'YOUTUBE'].includes(platform));
    if ((needsImage || needsVideo) && (String(process.env.SOCIAL_MEDIA_IMAGE_GENERATION_ENABLED).toLowerCase() !== 'true' || !process.env.OPENAI_API_KEY)) return res.status(409).json({ error: 'Configure OPENAI_API_KEY e SOCIAL_MEDIA_IMAGE_GENERATION_ENABLED=true para gerar as mídias dos canais selecionados.' });
    if (needsVideo && String(process.env.SOCIAL_MEDIA_VIDEO_GENERATION_ENABLED).toLowerCase() !== 'true') return res.status(409).json({ error: 'Habilite SOCIAL_MEDIA_VIDEO_GENERATION_ENABLED=true para TikTok/YouTube.' });
    if (needsVideo && !(await isVideoRendererAvailable())) return res.status(409).json({ error: 'FFmpeg não está disponível. Configure FFMPEG_PATH ou instale FFmpeg para TikTok/YouTube.' });
    if (needsImage || needsVideo) {
      let base: URL;
      try { base = new URL(String(process.env.PUBLIC_BASE_URL || '')); } catch { return res.status(409).json({ error: 'Configure PUBLIC_BASE_URL HTTPS para que as redes possam acessar as mídias geradas.' }); }
      if (base.protocol !== 'https:') return res.status(409).json({ error: 'PUBLIC_BASE_URL precisa ser HTTPS público.' });
      if (autoPublishPlatforms.includes('YOUTUBE')) {
        const allowedHosts = (process.env.SOCIAL_MEDIA_MEDIA_ALLOWED_HOSTS || '').split(',').map((x: string) => x.trim().toLowerCase()).filter(Boolean);
        if (!allowedHosts.includes(base.hostname.toLowerCase())) return res.status(409).json({ error: 'Inclua o domínio de PUBLIC_BASE_URL em SOCIAL_MEDIA_MEDIA_ALLOWED_HOSTS para validar mídia do YouTube.' });
      }
    }
  }
  const settings = {
    ...current, autoGenerateEnabled, autoPublishEnabled, autoPublishPlatforms,
    contentTheme: String(req.body?.contentTheme ?? current.contentTheme ?? workspace.niche ?? workspace.name).slice(0, 300),
    brandVoice: String(req.body?.brandVoice ?? current.brandVoice ?? 'profissional, humano e confiável').slice(0, 300),
    contentInstructions: String(req.body?.contentInstructions ?? current.contentInstructions ?? '').slice(0, 2000),
    postsPerDayPerPlatform: Number(current.postsPerDayPerPlatform) || 4
  };
  const updated = await prisma.socialWorkspace.update({ where: { id: workspace.id }, data: { settings: JSON.stringify(settings) }, select: { id: true, name: true, settings: true } });
  res.json({ workspace: updated, message: autoPublishEnabled ? `Automação ativada para: ${autoPublishPlatforms.join(', ')}. TikTok continuará exigindo consentimento explícito por publicação.` : 'Configurações de automação salvas.' });
});

router.post('/accounts/:accountId/select', async (req, res) => {
  const account = await prisma.socialAccount.findUnique({ where: { id: req.params.accountId } });
  if (!account || !account.accessTokenEncrypted || !['CONNECTED', 'AUTHORIZED', 'AVAILABLE'].includes(account.status)) return res.status(409).json({ error: 'Autorize esta conta antes de selecioná-la.' });
  await prisma.$transaction([
    prisma.socialAccount.updateMany({ where: { workspaceId: account.workspaceId, platform: account.platform, status: { in: ['CONNECTED', 'AUTHORIZED'] } }, data: { status: 'AVAILABLE' } }),
    prisma.socialAccount.update({ where: { id: account.id }, data: { status: 'CONNECTED', lastError: null } })
  ]);
  res.json({ selected: true, accountId: account.id, platform: account.platform, message: 'Conta de destino selecionada para este projeto.' });
});

router.post('/accounts/:accountId/connect', async (req, res) => {
  try {
    const account = await prisma.socialAccount.findUnique({ where: { id: req.params.accountId }, include: { workspace: true } });
    if (!account || !account.workspace.active) return res.status(404).json({ error: 'Conta social ou projeto não encontrado.' });
    const authorizationUrl = await createSocialAuthorizationUrl(account.id);
    res.json({ authorizationUrl, platform: account.platform, expiresInSeconds: 600, message: 'Abra a URL e autorize somente as permissões necessárias.' });
  } catch (error: any) {
    res.status(400).json({ error: String(error?.message || 'Não foi possível iniciar OAuth.').slice(0, 400) });
  }
});

router.get('/workspaces/:workspaceId/automation-runs', async (req, res) => {
  const workspace = await prisma.socialWorkspace.findUnique({ where: { id: req.params.workspaceId }, select: { id: true } });
  if (!workspace) return res.status(404).json({ error: 'Projeto não encontrado.' });
  const take = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const runs = await prisma.socialAutomationRun.findMany({ where: { workspaceId: workspace.id }, orderBy: { startedAt: 'desc' }, take });
  res.json({ runs });
});

router.get('/workspaces/:workspaceId/posts', async (req, res) => {
  const take = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const posts = await prisma.socialPost.findMany({
    where: { workspaceId: req.params.workspaceId, ...(req.query.status ? { status: String(req.query.status) } : {}) },
    orderBy: [{ scheduledFor: 'asc' }, { createdAt: 'desc' }], take,
    include: { logs: { orderBy: { createdAt: 'desc' }, take: 3 } }
  });
  res.json({ posts });
});

router.post('/workspaces/:workspaceId/posts', async (req, res) => {
  const workspace = await prisma.socialWorkspace.findUnique({ where: { id: req.params.workspaceId } });
  if (!workspace) return res.status(404).json({ error: 'Projeto não encontrado.' });
  const platform = normalizePlatform(req.body?.platform);
  const caption = String(req.body?.caption || '').trim();
  if (!platform) return res.status(400).json({ error: 'Plataforma inválida.' });
  if (!caption || caption.length > 5000) return res.status(400).json({ error: 'Legenda obrigatória (máximo 5.000 caracteres).' });
  const scheduledFor = req.body?.scheduledFor ? new Date(req.body.scheduledFor) : null;
  if (scheduledFor && Number.isNaN(scheduledFor.getTime())) return res.status(400).json({ error: 'Data de agendamento inválida.' });
  const post = await prisma.socialPost.create({ data: {
    workspaceId: workspace.id, platform, caption,
    title: req.body?.title ? String(req.body.title).slice(0, 200) : null,
    contentType: String(req.body?.contentType || 'IMAGE').toUpperCase(),
    hashtags: Array.isArray(req.body?.hashtags) ? req.body.hashtags.map(String).join(' ') : (req.body?.hashtags ? String(req.body.hashtags) : null),
    mediaUrls: Array.isArray(req.body?.mediaUrls) ? safeJson(req.body.mediaUrls) : null,
    linkUrl: req.body?.linkUrl ? String(req.body.linkUrl).slice(0, 2048) : null,
    scheduledFor, status: scheduledFor ? 'SCHEDULED' : 'DRAFT'
  } });
  res.status(201).json({ post });
});

router.post('/workspaces/:workspaceId/generate-batch', async (req, res) => {
  const workspace = await prisma.socialWorkspace.findUnique({ where: { id: req.params.workspaceId } });
  if (!workspace) return res.status(404).json({ error: 'Projeto não encontrado.' });
  const topic = String(req.body?.topic || '').trim();
  if (topic.length < 3) return res.status(400).json({ error: 'Informe o tema/campanha.' });
  const requestedCount = Number(req.body?.count);
  const count = Number.isFinite(requestedCount) ? Math.min(30, Math.max(1, Math.floor(requestedCount))) : 6;
  const brands = await prisma.socialBrand.findMany({ where: { workspaceId: workspace.id, active: true }, include: { products: { where: { active: true }, take: 100, orderBy: { name: 'asc' } } }, orderBy: { name: 'asc' } });
  const brand = brands[0];
  if (!brand) return res.status(409).json({ error: 'SOCIAL_BRAND_REQUIRED', message: 'Cadastre uma marca ativa antes de gerar conteúdo.' });
  const drafts: Array<{ platform: Platform; product: (typeof brand.products)[number] | null; creative: Awaited<ReturnType<typeof generateCreative>> }> = [];
  for (let index = 0; index < count; index++) {
    const platform = PLATFORMS[index % PLATFORMS.length];
    const product = brand.products.length ? brand.products[index % brand.products.length] : null;
    try {
      const creative = await generateCreative({ brand, product, platform, angle: `${topic} variation ${index + 1}`, instructions: String(req.body?.instructions || '').trim().slice(0, 2000) });
      drafts.push({ platform, product, creative });
    } catch (error: any) {
      return res.status(['AI_PROVIDER_UNAVAILABLE', 'AI_PROVIDER_NOT_CONFIGURED'].includes(error?.message) ? 503 : 502)
        .json({ error: String(error?.message || 'AI_CREATIVE_FAILED'), created: 0 });
    }
  }
  const posts = await prisma.$transaction(drafts.map(({ platform, product, creative }) => prisma.socialPost.create({ data: {
    workspaceId: workspace.id, platform, title: creative.title, caption: creative.caption,
    hashtags: creative.hashtags.join(' '), contentType: creative.contentType,
    status: 'DRAFT', metadata: JSON.stringify({ socialBrandId: brand.id, socialProductId: product?.id || null, aiProvider: creative.provider, aiModel: creative.model, aiFallback: creative.fallback, claimsUsed: creative.claimsUsed, source: 'social-media-factory' })
  } })));
  res.status(201).json({ created: posts.length, posts, message: 'Conteúdo criado como rascunho; revise e agende.', provider: posts.length ? JSON.parse(posts[0].metadata || '{}').aiProvider : null });
});
router.post('/posts/:postId/schedule', async (req, res) => {
  const scheduledFor = new Date(req.body?.scheduledFor);
  if (Number.isNaN(scheduledFor.getTime()) || scheduledFor.getTime() <= Date.now()) return res.status(400).json({ error: 'Agende para uma data futura válida.' });
  const existing = await prisma.socialPost.findUnique({ where: { id: req.params.postId } });
  if (!existing) return res.status(404).json({ error: 'Publicação não encontrada.' });
  let metadata: Record<string, any> = {};
  try { metadata = JSON.parse(existing.metadata || '{}'); } catch {}
  if (existing.platform === 'TIKTOK') {
    if (req.body?.tiktokConsent !== true) return res.status(400).json({ error: 'TikTok exige confirmação explícita para enviar este conteúdo à conta autorizada.' });
    metadata.tiktokConsentAt = new Date().toISOString();
  }
  const post = await prisma.socialPost.update({ where: { id: req.params.postId }, data: { scheduledFor, status: 'SCHEDULED', lastError: null, metadata: JSON.stringify(metadata) } });
  res.json({ post });
});

router.post('/posts/:postId/publish', async (req, res) => {
  const post = await prisma.socialPost.findUnique({ where: { id: req.params.postId }, include: { postingJob: true } });
  if (!post) return res.status(404).json({ error: 'Publicação não encontrada.' });
  if (post.postingJob) return res.status(409).json({ error: 'AUTO_POST_JOB_REQUIRES_APPROVAL_AND_WORKER', jobId: post.postingJob.id });
  if (post.status === 'PUBLISHED') return res.status(409).json({ error: 'Esta publicação já foi enviada.', post });
  const result = await publishQueuedSocialPost(post.id);
  if (!result.accepted) return res.status(409).json(result);
  res.json({ ...result, message: result.message || 'Solicitação processada.' });
});

router.get('/posts/:postId/logs', async (req, res) => {
  const logs = await prisma.socialPublishLog.findMany({ where: { postId: req.params.postId }, orderBy: { createdAt: 'desc' }, take: 100 });
  res.json({ logs });
});


// Rota de teste para geração de vídeo (Requer chave de admin)
router.post('/test-generate-video', async (req: Request, res: Response) => {
  try {
    const { postId, scriptText, voiceId } = req.body;
    if (!postId || !scriptText) {
      return res.status(400).json({ error: 'postId e scriptText são obrigatórios' });
    }
    
    const result = await generateVideoForPost({ postId, scriptText, voiceId });
    
    if (result.success) {
      return res.json({ success: true, message: 'Vídeo gerado com sucesso!', videoUrl: result.videoUrl });
    } else {
      return res.status(500).json({ success: false, error: result.error });
    }
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error.message });
  }
});
export default router;
