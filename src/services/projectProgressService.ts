import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { prisma } from '../modules/mercadoLivre/lib/prisma';
import { Prisma } from '@prisma/client';

type ModuleSpec = {
  id: string; name: string; implementation: string[]; tests: RegExp[]; env: string[]; model?: string; models?: string[];
};
const specs: ModuleSpec[] = [
  { id: 'rb-factory-sites', name: 'RB Factory Sites', implementation: ['src/services/rbFactorySalesService.ts', 'src/modules/rb-factory-sites'], tests: [/rbFactory|proposalGenerator|netlifyDeployment/i], env: ['GOOGLE_PLACES_API_KEY', 'NETLIFY_AUTH_TOKEN'], model: 'Website' },
  { id: 'social-media-factory', name: 'Social Media Factory', implementation: ['src/modules/social-media-factory/social-media-factory.publisher.ts'], tests: [/socialMediaFactory|socialPosting/i], env: ['FACEBOOK_APP_ID', 'INSTAGRAM_ACCESS_TOKEN'], model: 'SocialPost' },
  { id: 'auto-post-engine', name: 'Auto Post Engine', implementation: ['src/modules/social-media-factory/posting.service.ts'], tests: [/socialPosting/i], env: ['REDIS_URL'], model: 'SocialPostJob' },
  { id: 'afiliados-qwen', name: 'Afiliados IA / Qwen', implementation: ['src/modules/afiliados-ia/services/copywriter.service.ts'], tests: [/affiliate|hotmart|tiktokAffiliate/i], env: ['QWEN_API_KEY'], model: 'AfiliadoProduto' },
  { id: 'mercado-livre', name: 'Mercado Livre', implementation: ['src/modules/mercadoLivre'], tests: [/mercadoLivre|mercadolivre/i], env: ['MERCADO_LIVRE_APP_ID', 'MERCADO_LIVRE_CLIENT_SECRET', 'MERCADO_LIVRE_REDIRECT_URI'], model: 'MercadoLivreAccount' },
  { id: 'dropshipping', name: 'Dropshipping', implementation: ['src/modules/dropshipping', 'src/routes/supplierRoutes.ts'], tests: [/dropshipping|supplier/i], env: ['MERCADO_LIVRE_APP_ID'], model: 'Supplier' },
  { id: 'blog-factory', name: 'Blog Factory IA', implementation: ['src/modules/blogFactory/blogFactory.scheduler.ts'], tests: [/blogFactory/i], env: ['BLOG_FACTORY_WORDPRESS_URL', 'BLOG_FACTORY_WORDPRESS_APP_PASSWORD'], model: 'BlogArticle' },
  { id: 'factory-ebooks', name: 'Factory Ebooks IA', implementation: ['src/modules/factory-ebook'], tests: [/factoryEbook|factory-ebook/i], env: ['CANVA_ACCESS_TOKEN'], model: 'Ebook' },
  { id: 'tiktok', name: 'TikTok', implementation: ['src/modules/afiliados-ia'], tests: [/tiktok/i], env: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'], model: 'AfiliadoCopy' },
  { id: 'checkout-pix', name: 'Checkout e PIX', implementation: ['src/modules/payment', 'src/routes/paymentRoutes.ts'], tests: [/payment|pix/i], env: ['PAYMENT_PROVIDER_API_KEY'], model: 'Payment' },
  { id: 'dashboard-auth', name: 'Dashboard e autenticação', implementation: ['public/dashboard/index.html', 'src/middlewares/security.ts'], tests: [/dashboard|authRoutes/i], env: ['SALE_IA_ADMIN_KEY'], model: 'SystemConfig', models: ['SystemConfig', 'SalesAction', 'DropshipSupplier', 'EditorialProject'] },
  { id: 'shared-infrastructure', name: 'Infraestrutura compartilhada', implementation: ['prisma/schema.prisma', 'src/app.ts'], tests: [/server_db|payment|webhook/i], env: ['DATABASE_URL', 'REDIS_URL'], model: 'Lead' },
];

const root = process.cwd();
const statePath = path.join(root, '.local-state', 'progress-evidence.json');
type Evidence = { tests?: { passed: boolean; passedFiles?: string[]; failedFiles?: string[]; files?: string[]; fileTimestamps?: Record<string, string>; lastRunPassed?: boolean; completedAt: string }; typecheck?: { passed: boolean; at: string }; build?: { passed: boolean; at: string } };

function readEvidence(): Evidence {
  try { return JSON.parse(fs.readFileSync(statePath, 'utf8')) as Evidence; } catch { return {}; }
}
function allFilesExist(files: string[]) { return files.some(file => fs.existsSync(path.join(root, file))); }
function clamp(value: number) { return Math.max(0, Math.min(100, Math.round(value))); }
function newestMtime(files: string[]) {
  let newest = 0;
  const visit = (absolute: string, depth: number) => {
    try {
      const stat = fs.statSync(absolute);
      if (stat.isDirectory() && depth < 4) for (const child of fs.readdirSync(absolute)) visit(path.join(absolute, child), depth + 1);
      else if (stat.isFile()) newest = Math.max(newest, stat.mtimeMs);
    } catch { /* missing evidence path */ }
  };
  for (const file of files) visit(path.join(root, file), 0);
  return newest;
}
function matchingTestPaths(patterns: RegExp[]) {
  const found: string[] = [];
  const visit = (directory: string) => {
    try {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const absolute = path.join(directory, entry.name);
        if (entry.isDirectory()) visit(absolute);
        else if (entry.isFile() && patterns.some(pattern => pattern.test(path.relative(root, absolute).replaceAll('\\', '/')))) found.push(path.relative(root, absolute).replaceAll('\\', '/'));
      }
    } catch { /* optional test folder */ }
  };
  visit(path.join(root, 'tests'));
  return found;
}
export function calculateProjectProgress(input: { specs: ModuleSpec[]; evidence: Evidence; adminConfigured: boolean; dbAvailable: boolean; tableNames?: string[]; serverAvailable: boolean; now?: Date }) {
  const modules = input.specs.map(spec => {
    const implementation = allFilesExist(spec.implementation);
    const expectedTests = matchingTestPaths(spec.tests);
    const passedFiles = input.evidence.tests?.passedFiles || input.evidence.tests?.files || [];
    const matchingTests = expectedTests.filter(file => passedFiles.includes(file));
    const failedTestFiles = expectedTests.filter(file => (input.evidence.tests?.failedFiles || []).includes(file));
    const changedAt = newestMtime([...spec.implementation, ...expectedTests, 'jest.config.js', 'package.json', 'prisma/schema.prisma']);
    const testsAreFresh = expectedTests.every(file => Date.parse(input.evidence.tests?.fileTimestamps?.[file] || '') >= changedAt);
    const tested = expectedTests.length > 0 && matchingTests.length === expectedTests.length && failedTestFiles.length === 0 && testsAreFresh;
    const quality = input.evidence.typecheck?.passed === true && input.evidence.build?.passed === true && Date.parse(input.evidence.typecheck.at) >= changedAt && Date.parse(input.evidence.build.at) >= changedAt;
    const requiredModels = spec.models || (spec.model ? [spec.model] : []);
    const modelDefinitions = new Set(Prisma.dmmf.datamodel.models.map(model => model.name));
    const missingTables = requiredModels.filter(model => !modelDefinitions.has(model) || !(input.tableNames || []).includes(model));
    const persisted = requiredModels.length > 0 && input.dbAvailable && missingTables.length === 0;
    const authTests = (input.evidence.tests?.passedFiles || []).filter(file => /auth|security/i.test(file));
    const failedAuthTests = (input.evidence.tests?.failedFiles || []).filter(file => /auth|security/i.test(file));
    const securityChangedAt = newestMtime(['src/middlewares/security.ts', ...authTests, ...failedAuthTests]);
    const authTestsAreFresh = authTests.length > 0 && authTests.every(file => Date.parse(input.evidence.tests?.fileTimestamps?.[file] || '') >= securityChangedAt);
    const secure = input.adminConfigured && fs.existsSync(path.join(root, 'src/middlewares/security.ts')) && authTestsAreFresh && failedAuthTests.length === 0;
    const configured = spec.env.filter(name => Boolean(process.env[name]?.trim())).length;
    const configurationPercent = spec.env.length ? configured / spec.env.length : 0;
    const technicalPercent = clamp((implementation ? 25 : 0) + (tested ? 25 : 0) + (quality ? 20 : 0) + (persisted ? 10 : 0) + (secure ? 10 : 0) + (configurationPercent * 10));
    // Real external homologation is intentionally 0 until a verifiable production proof is recorded.
    const operationalPercent = clamp((input.serverAvailable ? 10 : 0) + (persisted ? 15 : 0) + (tested ? 20 : 0) + (configurationPercent * 25));
    const blockers: string[] = [];
    if (!implementation) blockers.push('Implementação principal não localizada.');
    if (!tested) blockers.push(input.evidence.tests ? 'Testes do módulo não aparecem aprovados na última execução registrada.' : 'Ainda não há execução de testes registrada.');
    if (!quality) blockers.push('Typecheck e build aprovados precisam constar na evidência local.');
    const missing = spec.env.filter(name => !process.env[name]?.trim());
    if (missing.length) blockers.push('Configuração ausente: ' + missing.join(', '));
    if (requiredModels.length && !persisted) blockers.push('Tabelas de persistência ausentes ou banco indisponível: ' + missingTables.join(', '));
    blockers.push('Homologação real de ponta a ponta ainda não registrada.');
    return { id: spec.id, name: spec.name, technicalPercent, operationalPercent, overallPercent: clamp((technicalPercent + operationalPercent) / 2), status: operationalPercent >= 90 && technicalPercent >= 90 ? 'CONCLUÍDO OPERACIONALMENTE' : technicalPercent >= 80 ? 'PRONTO PARA HOMOLOGAÇÃO' : 'TESTES PARCIAIS', implementation, testsPassed: tested, matchingTestFiles: matchingTests, qualityPassed: quality, persistenceObserved: persisted, integrationConfiguredPercent: clamp(configurationPercent * 100), homologated: false, blockers };
  });
  const technicalPercent = clamp(modules.reduce((sum, item) => sum + item.technicalPercent, 0) / modules.length);
  const operationalPercent = clamp(modules.reduce((sum, item) => sum + item.operationalPercent, 0) / modules.length);
  const overallPercent = clamp((technicalPercent + operationalPercent) / 2);
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ modules, technicalPercent, operationalPercent, evidenceAt: [input.evidence.tests?.completedAt, input.evidence.typecheck?.at, input.evidence.build?.at], dbAvailable: input.dbAvailable, serverAvailable: input.serverAvailable })).digest('hex');
  return { modules, technicalPercent, operationalPercent, overallPercent, remainingPercent: 100 - overallPercent, fingerprint, checkedAt: (input.now || new Date()).toISOString(), checks: { testRunAt: input.evidence.tests?.completedAt || null, testRunPassed: input.evidence.tests?.lastRunPassed ?? input.evidence.tests?.passed ?? null, typecheckAt: input.evidence.typecheck?.at || null, typecheckPassed: input.evidence.typecheck?.passed ?? null, buildAt: input.evidence.build?.at || null, buildPassed: input.evidence.build?.passed ?? null, databaseAvailable: input.dbAvailable, serverAvailable: input.serverAvailable, adminKeyConfigured: input.adminConfigured } };
}

export class ProjectProgressService {
  async snapshot(serverAvailable = true) {
    const evidence = readEvidence();
    let dbAvailable = false;
    let tableNames: string[] = [];
    try { await prisma.$queryRaw`SELECT 1`; tableNames = (await prisma.$queryRaw<Array<{ name: string }>>`SELECT name FROM sqlite_master WHERE type = 'table'`).map(row => row.name); dbAvailable = true; } catch { /* report unavailable without masking the dashboard */ }
    const snapshot = calculateProjectProgress({ specs, evidence, adminConfigured: Boolean(process.env.SALE_IA_ADMIN_KEY?.trim() || process.env.AFFILIATE_ADMIN_KEY?.trim()), dbAvailable, tableNames, serverAvailable });
    const progressDb = (prisma as any).projectProgressSnapshot;
    const previous = progressDb ? await progressDb.findFirst({ orderBy: { createdAt: 'desc' } }).catch(() => null) : null;
    const trend = previous ? snapshot.overallPercent - previous.overallPercent : null;
    try {
      if (!progressDb) throw new Error('PROGRESS_MIGRATION_NOT_APPLIED');
      await progressDb.upsert({
        where: { fingerprint: snapshot.fingerprint },
        create: { fingerprint: snapshot.fingerprint, technicalPercent: snapshot.technicalPercent, operationalPercent: snapshot.operationalPercent, overallPercent: snapshot.overallPercent, remainingPercent: snapshot.remainingPercent, trend: trend ?? 0, modulesJson: JSON.stringify(snapshot.modules), blockersJson: JSON.stringify(snapshot.modules.flatMap(module => module.blockers.map(reason => ({ moduleId: module.id, moduleName: module.name, reason })))), checksJson: JSON.stringify(snapshot.checks) },
        update: {},
      });
    } catch { /* aditive migration is prepared but never applied here; live calculations stay available */ }
    return { ...snapshot, trend, historyAvailable: Boolean(previous), historyStorageAvailable: tableNames.includes('ProjectProgressSnapshot'), history: await this.history(12) };
  }

  async history(limit = 50) {
    try {
      const progressDb = (prisma as any).projectProgressSnapshot;
      if (!progressDb) return [];
      const records = await progressDb.findMany({ orderBy: { createdAt: 'desc' }, take: Math.max(1, Math.min(100, limit)) });
      return records.map(record => ({ id: record.id, createdAt: record.createdAt.toISOString(), technicalPercent: record.technicalPercent, operationalPercent: record.operationalPercent, overallPercent: record.overallPercent, trend: record.trend, modules: JSON.parse(record.modulesJson), blockers: JSON.parse(record.blockersJson) }));
    } catch { return []; }
  }
}

export const projectProgressService = new ProjectProgressService();
