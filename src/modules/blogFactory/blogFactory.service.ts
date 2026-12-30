import { Prisma } from '@prisma/client';
import { isIP } from 'node:net';
import { prisma } from '../mercadoLivre/lib/prisma';
import { aiProviderManager } from '../../services/ai/aiProviderManager';
import { sendWordPressDraft, publishWordPressPost } from './wordpressPublisher';
const MAX_FEEDS = 20;
const ARTICLE_MIN_WORDS = 400;

function slugify(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'artigo';
}
function countEditorialWords(input: string): number {
  const text = String(input || '').replace(/<[^>]*>/g, ' ').replace(/&[a-z0-9#]+;/gi, ' ');
  return (text.match(/[\\p{L}\\p{N}]+(?:['’][\\p{L}\\p{N}]+)*/gu) || []).length;
}
function sanitizeEditorialHtml(input: string): string {
  let html = input
    .replace(/<(script|style|iframe|object|embed|form|input|button|textarea|select|svg|math|video|audio|source|link|meta|base)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|style|iframe|object|embed|svg|math|video|audio|source|link|meta|base)\b[^>]*\/?\s*>/gi, '');
  const allowed = new Set(['p','br','h1','h2','h3','h4','ul','ol','li','strong','b','em','i','blockquote','code','pre','a','hr']);
  html = html.replace(/<\/?([a-z0-9-]+)\b([^>]*)>/gi, (whole, rawName: string, rawAttrs: string) => {
    const name = String(rawName).toLowerCase();
    if (!allowed.has(name)) return '';
    if (whole.startsWith('</')) return name === 'br' || name === 'hr' ? '' : '</' + name + '>';
    if (name === 'br' || name === 'hr') return '<' + name + '>';
    if (name !== 'a') return '<' + name + '>';
    const hrefMatch = String(rawAttrs).match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const href = hrefMatch ? (hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || '') : '';
    try {
      const parsed = new URL(href);
      if (['http:', 'https:'].includes(parsed.protocol)) return '<a href="' + parsed.toString().replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '" rel="nofollow noopener">';
    } catch { /* discard unsafe or malformed links */ }
    return '<a>';
  });
  return html.trim();
}
function recencyScore(date: Date | null): number {
  if (!date) return 0;
  const ageDays = Math.max(0, (Date.now() - date.getTime()) / 86_400_000);
  return Math.max(0, Math.min(100, Math.round(100 - ageDays)));
}
function stripCdata(value: string): string {
  return value.replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '').replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}
function tag(block: string, name: string): string {
  const match = block.match(new RegExp('<(?:\\w+:)?' + name + '\\b[^>]*>([\\s\\S]*?)<\\/(?:\\w+:)?' + name + '>', 'i'));
  return match ? stripCdata(match[1]) : '';
}
export function validateBlogFeedUrl(value: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('BLOG_FEED_URL_INVALID'); }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
      host.endsWith('.internal') || host === 'metadata.google.internal') {
    throw new Error('BLOG_FEED_URL_BLOCKED');
  }
  if (isIP(host) === 4) {
    const octets = host.split('.').map(Number);
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127 || a >= 224 ||
        (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
        (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) ||
        (a === 198 && b === 51) || (a === 203 && b === 0)) {
      throw new Error('BLOG_FEED_URL_BLOCKED');
    }
  } else if (isIP(host) === 6) {
    const normalized = host.toLowerCase();
    if (normalized === '::' || normalized === '::1' || normalized.startsWith('fc') ||
        normalized.startsWith('fd') || normalized.startsWith('fe80:') ||
        normalized.startsWith('ff') || normalized.startsWith('::ffff:') ||
        !(normalized.startsWith('2') || normalized.startsWith('3'))) {
      throw new Error('BLOG_FEED_URL_BLOCKED');
    }
  }
  return url;
}

function configuredFeeds(): string[] {
  return (process.env.BLOG_FACTORY_FEEDS || '').split(/[\n,;]/).map(x => x.trim()).filter(Boolean).slice(0, MAX_FEEDS);
}
function errorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && (error as {code?: unknown}).code === 'P2025') return 'ARTICLE_NOT_FOUND';
  return error instanceof Error ? error.message : 'INTERNAL_ERROR';
}

export function parseGeneratedArticle(raw: string): {title?: string; excerpt?: string; body?: string; category?: string} {
  const text = String(raw || '').trim()
    .replace(/^\`\`\`(?:json)?\s*/i, '')
    .replace(/\s*\`\`\`$/, '')
    .trim();
  try { return JSON.parse(text); } catch {}

  const start = text.indexOf('{');
  if (start < 0) throw new Error('AI_PROVIDER_INVALID_JSON');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth++;
    else if (char === '}') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(text.slice(start, index + 1)); }
        catch { throw new Error('AI_PROVIDER_INVALID_JSON'); }
      }
    }
  }
  throw new Error('AI_PROVIDER_INVALID_JSON');
}

export class BlogFactoryService {
  async getStatus() {
    const [topics, drafts, approved, sent, published] = await Promise.all([
      prisma.blogFactoryTopic.count(),
      prisma.blogFactoryArticle.count({ where: { status: 'DRAFT' } }),
      prisma.blogFactoryArticle.count({ where: { status: 'APPROVED' } }),
      prisma.blogFactoryArticle.count({ where: { status: 'SENT_TO_WORDPRESS_DRAFT' } }),
      prisma.blogFactoryArticle.count({ where: { status: 'PUBLISHED' } })
    ]);
    const availableProviders = aiProviderManager.getAvailableProviders().filter(provider => provider.available);
    const feeds = configuredFeeds();
    return {
      module: 'blog-factory-ia',
      status: feeds.length === 0 ? 'CONFIGURATION_REQUIRED' : availableProviders.length === 0 ? 'AI_NOT_CONFIGURED' : 'READY',
      automationEnabled: String(process.env.BLOG_FACTORY_AUTORUN_ENABLED || '').toLowerCase() === 'true',
      aiConfigured: availableProviders.length > 0,
      aiProviders: availableProviders.map(({ name, model }) => ({ name, model })),
      wordpressConfigured: Boolean(process.env.BLOG_FACTORY_WORDPRESS_URL && process.env.BLOG_FACTORY_WORDPRESS_USERNAME && process.env.BLOG_FACTORY_WORDPRESS_APP_PASSWORD),
      feedsConfigured: feeds.length,
      counts: { topics, drafts, approved, sentToWordPressDraft: sent, published }
    };
  }

  async discoverTrends() {
    const feeds = configuredFeeds();
    if (!feeds.length) throw new Error('BLOG_FACTORY_FEEDS_NOT_CONFIGURED');
    let discovered = 0;
    const failures: string[] = [];
    for (const feedUrl of feeds) {
      try {
        const parsed = validateBlogFeedUrl(feedUrl);
        const response = await fetch(parsed.toString(), { redirect: 'error', signal: AbortSignal.timeout(15000), headers: { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' } });
        if (!response.ok) throw new Error('FEED_HTTP_' + response.status);
        const xml = await response.text();
        if (xml.length > 2_000_000) throw new Error('FEED_TOO_LARGE');
        const blocks = xml.match(/<(?:item|entry)\b[^>]*>[\s\S]*?<\/(?:item|entry)>/gi) || [];
        for (const block of blocks.slice(0, 30)) {
          const title = tag(block, 'title');
          let sourceUrl = tag(block, 'link');
          if (!sourceUrl) {
            const href = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i);
            sourceUrl = href?.[1] || '';
          }
          const summary = tag(block, 'description') || tag(block, 'summary') || tag(block, 'content');
          const dateRaw = tag(block, 'pubDate') || tag(block, 'published') || tag(block, 'updated');
          if (!title || !sourceUrl) continue;
          let normalized: string;
          try { const u = new URL(sourceUrl, feedUrl); if (!['http:', 'https:'].includes(u.protocol)) continue; normalized = u.toString(); }
          catch { continue; }
          const sourcePublishedAt = dateRaw && Number.isFinite(Date.parse(dateRaw)) ? new Date(dateRaw) : null;
          await prisma.blogFactoryTopic.upsert({
            where: { sourceUrl: normalized },
            create: { title: title.slice(0, 300), sourceUrl: normalized, sourceName: parsed.hostname, summary: summary.slice(0, 4000), trendScore: recencyScore(sourcePublishedAt), sourcePublishedAt, status: 'DISCOVERED' },
            update: { title: title.slice(0, 300), summary: summary.slice(0, 4000), trendScore: recencyScore(sourcePublishedAt), sourcePublishedAt }
          });
          discovered++;
        }
      } catch (error) {
        let host = 'invalid-feed-url';
        try { host = new URL(feedUrl).hostname; } catch { /* report malformed feed without masking the original error */ }
        failures.push(host + ':' + errorCode(error));
      }
    }
    return { discovered, feedsChecked: feeds.length, failures };
  }

  async listTopics(status?: string) {
    return prisma.blogFactoryTopic.findMany({
      ...(status ? { where: { status } } : {}),
      orderBy: [{ trendScore: 'desc' }, { createdAt: 'desc' }], take: 200
    });
  }

  async listArticles(status?: string) {
    return prisma.blogFactoryArticle.findMany({
      ...(status ? { where: { status } } : {}),
      include: { topic: { select: { title: true, sourceUrl: true, sourceName: true } } },
      orderBy: { updatedAt: 'desc' }, take: 200
    });
  }

  async generateArticle(topicId: string) {
    const topic = await prisma.blogFactoryTopic.findUnique({ where: { id: topicId } });
    if (!topic) throw new Error('TOPIC_NOT_FOUND');
    const existingArticle = await prisma.blogFactoryArticle.findFirst({ where: { topicId } });
    if (existingArticle) throw new Error('TOPIC_ALREADY_HAS_ARTICLE');

    // Claim the topic atomically so simultaneous manual/scheduled requests cannot generate duplicates.
    const claim = await prisma.blogFactoryTopic.updateMany({
      where: { id: topicId, status: 'DISCOVERED' },
      data: { status: 'GENERATING_ARTICLE' }
    });
    if (claim.count !== 1) {
      const latest = await prisma.blogFactoryTopic.findUnique({ where: { id: topicId } });
      if (latest?.status === 'ARTICLE_CREATED') throw new Error('TOPIC_ALREADY_HAS_ARTICLE');
      throw new Error('TOPIC_GENERATION_IN_PROGRESS');
    }

    try {
      const prompt = [
        'Você é um editor SEO. Escreva em português brasileiro um artigo original, útil e factual.',
        'Não invente dados nem copie a fonte. Cite a fonte original e diferencie fatos de opinião.',
        'Retorne somente um objeto JSON com title, excerpt, body e category.',
        'body deve conter HTML editorial seguro, sem scripts, iframes ou estilos inline. Nunca publique automaticamente.',
        'Produza artigo de pelo menos 600 palavras, com subtítulos H2/H3, introdução, conclusão e CTA moderado.',
        'Use apenas informações suportadas pela fonte ou conhecimento geral confiável.',
        JSON.stringify({ tema: topic.title, resumoFonte: topic.summary, fonte: topic.sourceUrl }),
      ].join('\n');
      const generation = await aiProviderManager.generateWithMetadata({ prompt, temperature: 0.5, jsonMode: true });
      if (!generation?.text) throw new Error('AI_PROVIDER_GENERATION_FAILED');
      const generated = parseGeneratedArticle(generation.text);
      const title = String(generated.title || topic.title).trim().slice(0, 300);
      const excerpt = String(generated.excerpt || topic.summary).trim().slice(0, 1000);
      const body = sanitizeEditorialHtml(String(generated.body || ''));
      const articleWordCount = countEditorialWords(body);
      if (articleWordCount < ARTICLE_MIN_WORDS) throw new Error('QUALITY_GATE_ARTICLE_TOO_SHORT');
      const baseSlug = slugify(title);
      let slug = baseSlug;
      for (let suffix = 2; await prisma.blogFactoryArticle.findUnique({ where: { slug } }); suffix++) slug = baseSlug.slice(0, 80) + '-' + suffix;
      const article = await prisma.blogFactoryArticle.create({
        data: { topicId, title, slug, excerpt, body, category: generated.category ? String(generated.category).slice(0, 100) : null,
          status: 'DRAFT', sourceUrls: JSON.stringify([topic.sourceUrl]), qualityNotes: JSON.stringify(['Revisão humana necessária antes de qualquer publicação.', `IA: ${generation.provider}/${generation.model}${generation.fallback ? ' (fallback)' : ''}.`]) }
      });
      await prisma.blogFactoryTopic.update({ where: { id: topicId }, data: { status: 'ARTICLE_CREATED' } });
      return article;
    } catch (error) {
      // The article insert may have succeeded even if updating the topic state failed.
      // Recover the topic state without masking the original error.
      try {
        const persistedArticle = await prisma.blogFactoryArticle.findFirst({ where: { topicId }, select: { id: true } });
        await prisma.blogFactoryTopic.updateMany({
          where: { id: topicId, status: 'GENERATING_ARTICLE' },
          data: { status: persistedArticle ? 'ARTICLE_CREATED' : 'DISCOVERED' }
        });
      } catch {
        // Preserve the original failure; stale-generation recovery can repair this state later.
      }
      throw error;
    }
  }

  async createDraft(topicId: string) {
    return this.generateArticle(topicId);
  }

  async updateDraft(id: string, input: {title?: string; excerpt?: string; body?: string; category?: string}) {
    const article = await prisma.blogFactoryArticle.findUnique({ where: { id } });
    if (!article) throw new Error('ARTICLE_NOT_FOUND');
    if (article.status !== 'DRAFT') throw new Error('ARTICLE_ALREADY_REVIEWED');
    const data: Prisma.BlogFactoryArticleUpdateInput = {};
    if (input.title !== undefined) data.title = input.title.trim().slice(0, 300);
    if (input.excerpt !== undefined) data.excerpt = input.excerpt.trim().slice(0, 1000);
    if (input.body !== undefined) data.body = sanitizeEditorialHtml(input.body);
    if (input.category !== undefined) data.category = input.category.trim().slice(0, 100) || null;
    if (!Object.keys(data).length) throw new Error('NO_VALID_FIELDS');
    return prisma.blogFactoryArticle.update({ where: { id }, data });
  }

  async approveArticle(id: string) {
    const article = await prisma.blogFactoryArticle.findUnique({ where: { id } });
    if (!article) throw new Error('ARTICLE_NOT_FOUND');
    if (article.status !== 'DRAFT') throw new Error('ARTICLE_ALREADY_REVIEWED');
    if (article.title.trim().length < 10 || countEditorialWords(article.body) < ARTICLE_MIN_WORDS) {
      throw new Error('QUALITY_GATE_INCOMPLETE_ARTICLE');
    }
    return prisma.blogFactoryArticle.update({
      where: { id },
      data: { status: 'APPROVED', qualityNotes: JSON.stringify(['Aprovado por operador via endpoint administrativo.']) }
    });
  }

  async recoverStalePublishingClaims(staleAfterMinutes = 30) {
    const safeMinutes = Number.isFinite(staleAfterMinutes) ? Math.min(24 * 60, Math.max(5, Math.floor(staleAfterMinutes))) : 30;
    const cutoff = new Date(Date.now() - safeMinutes * 60 * 1000);
    const [drafts, live] = await Promise.all([
      prisma.blogFactoryArticle.updateMany({
        where: { status: 'PUBLISHING_TO_WORDPRESS', wordpressPostId: null, updatedAt: { lt: cutoff } },
        data: { status: 'APPROVED' }
      }),
      prisma.blogFactoryArticle.updateMany({
        where: { status: 'PUBLISHING_TO_WORDPRESS_LIVE', wordpressPostId: { not: null }, updatedAt: { lt: cutoff } },
        data: { status: 'SENT_TO_WORDPRESS_DRAFT' }
      })
    ]);
    return { draftClaimsRecovered: drafts?.count ?? 0, liveClaimsRecovered: live?.count ?? 0 };
  }

  async publishArticle(id: string) {
    await this.recoverStalePublishingClaims();
    const article = await prisma.blogFactoryArticle.findUnique({ where: { id } });
    if (!article) throw new Error('ARTICLE_NOT_FOUND');
    if (article.status === 'SENT_TO_WORDPRESS_DRAFT' || article.wordpressPostId) throw new Error('ARTICLE_ALREADY_SENT_TO_WORDPRESS');
    if (article.status !== 'APPROVED') {
      if (article.status === 'PUBLISHING_TO_WORDPRESS') throw new Error('ARTICLE_PUBLISH_IN_PROGRESS');
      throw new Error('HUMAN_APPROVAL_REQUIRED');
    }

    // Atomic claim prevents two simultaneous requests from submitting the same article.
    const claim = await prisma.blogFactoryArticle.updateMany({
      where: { id, status: 'APPROVED', wordpressPostId: null },
      data: { status: 'PUBLISHING_TO_WORDPRESS' }
    });
    if (claim.count !== 1) throw new Error('ARTICLE_PUBLISH_IN_PROGRESS');

    try {
      const sources = JSON.parse(article.sourceUrls || '[]') as string[];
      const safeSources = sources.filter(url => { try { return ['http:', 'https:'].includes(new URL(url).protocol); } catch { return false; } });
      const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const sourceBlock = safeSources.length
        ? '<p><strong>Fontes:</strong> ' + safeSources.map(url => '<a href="' + escapeHtml(url) + '" rel="nofollow noopener">' + escapeHtml(url) + '</a>').join(' · ') + '</p>'
        : '';
      const result = await sendWordPressDraft({
        title: article.title, slug: article.slug, excerpt: article.excerpt,
        body: article.body + sourceBlock
      });
      return await prisma.blogFactoryArticle.update({
        where: { id },
        data: { status: 'SENT_TO_WORDPRESS_DRAFT', wordpressPostId: result.id, wordpressLink: result.link || null, qualityNotes: JSON.stringify(['Enviado ao WordPress como rascunho. ID WordPress: ' + result.id, result.link || '']) }
      });
    } catch (error) {
      // Restore approval if submission failed; the WordPress adapter checks the slug before creating.
      await prisma.blogFactoryArticle.updateMany({
        where: { id, status: 'PUBLISHING_TO_WORDPRESS', wordpressPostId: null },
        data: { status: 'APPROVED' }
      });
      throw error;
    }
  }

  async publishArticleLive(id: string) {
    await this.recoverStalePublishingClaims();
    const article = await prisma.blogFactoryArticle.findUnique({ where: { id } });
    if (!article) throw new Error('ARTICLE_NOT_FOUND');
    if (article.status === 'PUBLISHED') throw new Error('ARTICLE_ALREADY_PUBLISHED');
    if (article.status !== 'SENT_TO_WORDPRESS_DRAFT' || !article.wordpressPostId) {
      throw new Error('WORDPRESS_DRAFT_REQUIRED');
    }

    const claim = await prisma.blogFactoryArticle.updateMany({
      where: { id, status: 'SENT_TO_WORDPRESS_DRAFT', wordpressPostId: article.wordpressPostId },
      data: { status: 'PUBLISHING_TO_WORDPRESS_LIVE' },
    });
    if (claim.count !== 1) throw new Error('ARTICLE_LIVE_PUBLISH_IN_PROGRESS');

    try {
      const published = await publishWordPressPost(article.wordpressPostId);
      return await prisma.blogFactoryArticle.update({
        where: { id },
        data: {
          status: 'PUBLISHED',
          publishedAt: new Date(),
          wordpressLink: published.link || article.wordpressLink,
          qualityNotes: JSON.stringify(['Publicação pública confirmada pelo WordPress.', 'WordPress post ID: ' + published.id, published.link || '']),
        },
      });
    } catch (error) {
      await prisma.blogFactoryArticle.updateMany({
        where: { id, status: 'PUBLISHING_TO_WORDPRESS_LIVE', wordpressPostId: article.wordpressPostId },
        data: { status: 'SENT_TO_WORDPRESS_DRAFT' },
      });
      throw error;
    }
  }

  async runAutomationCycle() {
    const publishingRecovery = await this.recoverStalePublishingClaims();
    const staleBefore = new Date(Date.now() - 30 * 60 * 1000);
    const staleTopics = await prisma.blogFactoryTopic.findMany({
      where: { status: 'GENERATING_ARTICLE', updatedAt: { lt: staleBefore } },
      select: { id: true }
    });
    for (const stale of staleTopics) {
      const existing = await prisma.blogFactoryArticle.findFirst({ where: { topicId: stale.id }, select: { id: true } });
      await prisma.blogFactoryTopic.updateMany({
        where: { id: stale.id, status: 'GENERATING_ARTICLE' },
        data: { status: existing ? 'ARTICLE_CREATED' : 'DISCOVERED' }
      });
    }
    const aiRequested = String(process.env.BLOG_FACTORY_AI_ENABLED || '').toLowerCase() === 'true';
    const aiAvailable = aiProviderManager.getAvailableProviders().some(provider => provider.available);
    if (aiRequested && !aiAvailable) throw new Error('AI_PROVIDER_NOT_CONFIGURED');
    const aiEnabled = aiRequested && aiAvailable;
    const research = await this.discoverTrends();
    const maxConfigured = Number(process.env.BLOG_FACTORY_MAX_ARTICLES_PER_CYCLE || 3);
    const maxArticles = Number.isFinite(maxConfigured) ? Math.max(1, Math.min(10, Math.floor(maxConfigured))) : 3;
    const topics = aiEnabled ? await prisma.blogFactoryTopic.findMany({ where: { status: 'DISCOVERED' }, orderBy: [{ trendScore: 'desc' }, { createdAt: 'desc' }], take: maxArticles }) : [];
    const generated: string[] = [];
    const failures: Array<{topicId: string; error: string}> = [];
    for (const topic of topics) {
      try { const article = await this.generateArticle(topic.id); generated.push(article.id); }
      catch (error) { failures.push({ topicId: topic.id, error: errorCode(error) }); }
    }
    return { research, aiEnabled, topicsConsidered: topics.length, generatedArticleIds: generated, failures, publishingRecovery, requiresHumanApproval: true };
  }
}

export const blogFactoryService = new BlogFactoryService();

// Named facade exports used by blogFactory.controller.ts. Keep the controller
// decoupled from the class instance while preserving a single shared service.
export const getStatus = () => blogFactoryService.getStatus();
export const discoverTrends = () => blogFactoryService.discoverTrends();
export const listTopics = (status?: string) => blogFactoryService.listTopics(status);
export const listArticles = (status?: string) => blogFactoryService.listArticles(status);
export const generateArticle = (topicId: string) => blogFactoryService.generateArticle(topicId);
export const createDraft = (topicId: string) => blogFactoryService.createDraft(topicId);
export const updateDraft = (id: string, input: { title?: string; excerpt?: string; body?: string; category?: string }) =>
  blogFactoryService.updateDraft(id, input);
export const approveArticle = (id: string) => blogFactoryService.approveArticle(id);
export const publishArticle = (id: string) => blogFactoryService.publishArticle(id);
export const publishArticleLive = (id: string) => blogFactoryService.publishArticleLive(id);
export const runAutomationCycle = () => blogFactoryService.runAutomationCycle();
