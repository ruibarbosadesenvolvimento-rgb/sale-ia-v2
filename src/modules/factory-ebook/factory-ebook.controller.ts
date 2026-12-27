import { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { createHash } from 'node:crypto';
import { AmazonExpertService } from './services/amazon-expert.service';
import { PDFGeneratorService } from './services/pdf-generator.service';
import { GeminiImageService } from './services/gemini-image.service';
import { AmazonUploadAssistant } from './services/amazon-upload.service';
import { SocialPublisherService } from './services/social-publisher.service';
import { cleanupGeneratedEbookImages } from './services/generated-image-cleanup.service';

const prisma = new PrismaClient();
const amazonExpert = new AmazonExpertService();
const pdfGenerator = new PDFGeneratorService();
const geminiImage = new GeminiImageService();
const amazonUpload = new AmazonUploadAssistant();
const socialPublisher = new SocialPublisherService();

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

function publicPdfPayload(result: any) {
  if (!result?.sucesso || typeof result.pdfPath !== 'string') return result;
  const fileName = path.basename(result.pdfPath);
  const metadata = result.metadata && typeof result.metadata === 'object'
    ? { ...result.metadata, arquivoPDF: fileName, arquivoCapaSeparado: result.metadata.arquivoCapaSeparado ? path.basename(String(result.metadata.arquivoCapaSeparado)) : null }
    : result.metadata;
  return {
    sucesso: true,
    arquivoPDF: fileName,
    downloadEndpoint: `/livro/${encodeURIComponent(fileName)}/download`,
    metadata,
  };
}


export const statusFactoryEbook = async (_req: Request, res: Response) => {
  const outputDir = path.resolve(process.cwd(), 'output', 'factory-ebook');
  let outputWritable = false;
  try { fs.accessSync(outputDir, fs.constants.W_OK); outputWritable = true; } catch { /* directory may be created on first generation */ }
  let databaseAvailable = false;
  try { await prisma.$queryRawUnsafe('SELECT 1'); databaseAvailable = true; } catch { databaseAvailable = false; }
  const imageProviderConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const status = !databaseAvailable ? 'DEGRADED' : !imageProviderConfigured ? 'AI_NOT_CONFIGURED' : 'READY_FOR_CONFIGURATION';
  return res.json({
    sucesso: databaseAvailable,
    module: 'factory-ebook',
    status,
    capabilities: {
      imageGeneration: imageProviderConfigured,
      pdfInteriorGeneration: true,
      kdpMetadataPreparation: true,
      directKdpUpload: false,
      socialCalendarDraftImport: databaseAvailable,
    },
    storage: { outputDirectoryWritable: outputWritable, createdOnFirstGeneration: !outputWritable },
    requirements: [
      ...(!imageProviderConfigured ? ['GEMINI_API_KEY'] : []),
      ...(!outputWritable ? ['Permissão de escrita em output/factory-ebook'] : []),
      ...(!databaseAvailable ? ['Conectividade com banco de dados'] : []),
    ],
  });
};

export const analisarNichoAmazon = async (req: Request, res: Response) => {
  const nicho = text(req.params.nicho, 120);
  if (!nicho) return res.status(400).json({ sucesso: false, erro: 'Nicho invalido' });
  try {
    return res.json({ sucesso: true, dados: await amazonExpert.analisarNicho(nicho) });
  } catch (error: unknown) {
    console.error('[Factory Ebook] Amazon niche error:', error instanceof Error ? error.message : 'UNKNOWN_ERROR');
    return res.status(500).json({ sucesso: false, erro: 'FACTORY_EBOOK_AMAZON_NICHE_FAILED' });
  }
};

export const listarTendenciasAmazon = async (_req: Request, res: Response) => {
  try {
    return res.json({ sucesso: true, dados: await amazonExpert.listarTendencias() });
  } catch (error: unknown) {
    console.error('[Factory Ebook] Trends error:', error instanceof Error ? error.message : 'UNKNOWN_ERROR');
    return res.status(500).json({ sucesso: false, erro: 'FACTORY_EBOOK_TRENDS_FAILED' });
  }
};

export const gerarLivroPDF = async (req: Request, res: Response) => {
  try {
    const config = req.body;
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      return res.status(400).json({ sucesso: false, erro: 'Configuracao invalida' });
    }
    const titulo = text((config as any).titulo, 200);
    const tema = text((config as any).tema, 120);
    if (!titulo || !tema) return res.status(400).json({ sucesso: false, erro: 'Titulo e tema obrigatorios' });
    const result: any = await pdfGenerator.gerarLivroColorir({ ...(config as any), titulo, tema });
    return result?.sucesso ? res.json(publicPdfPayload(result)) : res.status(422).json(result);
  } catch (error: unknown) {
    console.error('[Factory Ebook] PDF error:', error instanceof Error ? error.message : 'UNKNOWN_ERROR');
    return res.status(500).json({ sucesso: false, erro: 'FACTORY_EBOOK_PDF_FAILED' });
  }
};

export const gerarLivroCompleto = async (req: Request, res: Response) => {
  const generatedImagePaths: string[] = [];
  try {
    const config = req.body;
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      return res.status(400).json({ sucesso: false, erro: 'Configuracao invalida' });
    }

    const titulo = text((config as any).titulo, 200);
    const tema = text((config as any).tema, 120);
    if (!titulo || !tema) return res.status(400).json({ sucesso: false, erro: 'Titulo e tema obrigatorios' });

    const rawPages = Number((config as any).numeroPaginas);
    const numeroPaginas = Math.max(1, Math.min(200, Number.isFinite(rawPages) ? Math.floor(rawPages) : 10));
    const promptsInput = Array.isArray((config as any).promptsImagem) ? (config as any).promptsImagem : [];
    const prompts = Array.from({ length: numeroPaginas }, (_, i) => {
      const supplied = text(promptsInput[i], 2000);
      return supplied || `${tema}, desenho original para colorir, página ${i + 1}`;
    });

    const imagens: Array<string | { filePath?: string }> = Array.isArray((config as any).imagens)
      ? (config as any).imagens.slice(0, numeroPaginas)
      : [];

    if (imagens.length < numeroPaginas) {
      for (let i = imagens.length; i < numeroPaginas; i++) {
        const generated = await geminiImage.gerarImagemUnica(
          prompts[i],
          `livro-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 8)}`
        );
        if (!generated.sucesso) {
          cleanupGeneratedEbookImages(generatedImagePaths);
          return res.status(503).json({
            sucesso: false,
            etapa: 'imagem',
            pagina: i + 1,
            erro: 'FACTORY_EBOOK_IMAGE_GENERATION_FAILED',
            promptsImagem: prompts
          });
        }
        imagens.push(generated);
        const generatedFilePath = (generated as { filePath?: unknown }).filePath;
        if (typeof generatedFilePath === 'string') generatedImagePaths.push(generatedFilePath);
      }
    }

    const resultado = await pdfGenerator.gerarLivroColorir({
      ...(config as any),
      titulo,
      tema,
      numeroPaginas,
      promptsImagem: prompts,
      imagens
    });
    const sucesso = Boolean((resultado as any)?.sucesso);
    if (!sucesso) cleanupGeneratedEbookImages(generatedImagePaths);
    return res.status(sucesso ? 200 : 422).json({ sucesso, etapa: 'pdf', dados: publicPdfPayload(resultado), imagensGeradas: imagens.length });
  } catch (error: unknown) {
    cleanupGeneratedEbookImages(generatedImagePaths);
    console.error('[Factory Ebook] Complete book error:', error instanceof Error ? error.message : 'UNKNOWN_ERROR');
    return res.status(500).json({ sucesso: false, erro: 'FACTORY_EBOOK_COMPLETE_FAILED' });
  }
};

export const gerarImagemComGemini = async (req: Request, res: Response) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ sucesso: false, erro: 'Configuracao invalida' });
    }
    const prompt = text((body as any).prompt, 2000);
    const fileName = text((body as any).fileName, 180);
    if (!prompt || !fileName) return res.status(400).json({ sucesso: false, erro: 'Prompt e fileName obrigatorios' });
    const result = await geminiImage.gerarImagemUnica(prompt, fileName);
    return result.sucesso ? res.json(result) : res.status(503).json(result);
  } catch (error: unknown) {
    console.error('[Factory Ebook] Image error:', error instanceof Error ? error.message : 'UNKNOWN_ERROR');
    return res.status(500).json({ sucesso: false, erro: 'FACTORY_EBOOK_IMAGE_FAILED' });
  }
};

export const prepararUploadAmazon = async (req: Request, res: Response) => {
  try {
    const metadataLivro = req.body?.metadataLivro;
    if (!metadataLivro || typeof metadataLivro !== 'object' || Array.isArray(metadataLivro)) {
      return res.status(400).json({ sucesso: false, erro: 'Metadata do livro obrigatoria' });
    }
    return res.json({ sucesso: true, dados: amazonUpload.gerarMetadadosKDP(metadataLivro) });
  } catch (error: unknown) {
    console.error('[Factory Ebook] Amazon upload error:', error instanceof Error ? error.message : 'UNKNOWN_ERROR');
    return res.status(500).json({ sucesso: false, erro: 'FACTORY_EBOOK_AMAZON_UPLOAD_FAILED' });
  }
};

export const gerarCalendarioSocial = async (req: Request, res: Response) => {
  try {
    const metadataLivro = req.body?.metadataLivro;
    if (!metadataLivro || typeof metadataLivro !== 'object' || Array.isArray(metadataLivro)) {
      return res.status(400).json({ sucesso: false, erro: 'Metadata do livro obrigatoria' });
    }
    return res.json({ sucesso: true, dados: socialPublisher.gerarCalendario30Dias(metadataLivro) });
  } catch (error: unknown) {
    console.error('[Factory Ebook] Social calendar error:', error instanceof Error ? error.message : 'UNKNOWN_ERROR');
    return res.status(500).json({ sucesso: false, erro: 'FACTORY_EBOOK_SOCIAL_FAILED' });
  }
};

export const importarCalendarioSocial = async (req: Request, res: Response) => {
  const workspaceId = text(req.body?.workspaceId, 80);
  const metadataLivro = req.body?.metadataLivro;
  if (!workspaceId || !metadataLivro || typeof metadataLivro !== 'object' || Array.isArray(metadataLivro)) {
    return res.status(400).json({ sucesso: false, erro: 'WORKSPACE_AND_BOOK_METADATA_REQUIRED' });
  }
  const bookTitle = text(metadataLivro.titulo, 200);
  const bookTheme = text(metadataLivro.tema, 120);
  if (!bookTitle || !bookTheme) return res.status(400).json({ sucesso: false, erro: 'BOOK_TITLE_AND_THEME_REQUIRED' });
  const importKey = createHash('sha256').update(workspaceId + ':' + bookTitle.toLowerCase() + ':' + bookTheme.toLowerCase()).digest('hex');
  try {
    const calendar = socialPublisher.gerarCalendario30Dias({ ...metadataLivro, titulo: bookTitle, tema: bookTheme });
    const rows = calendar.map(item => ({
      workspaceId,
      platform: item.dia % 2 === 0 ? 'TIKTOK' : 'INSTAGRAM',
      contentType: 'TEXT',
      title: bookTitle,
      caption: (item.hook + '\\n\\n' + item.legenda).slice(0, 5000),
      hashtags: item.hashtags,
      status: 'DRAFT',
      metadata: JSON.stringify({ source: 'factory-ebook-calendar', importKey, bookTitle, bookTheme, day: item.dia, suggestedPlatform: item.plataforma }),
    }));
    const created = await prisma.$transaction(async tx => {
      const workspace = await tx.socialWorkspace.findUnique({ where: { id: workspaceId }, select: { id: true, active: true } });
      if (!workspace?.active) throw new Error('SOCIAL_WORKSPACE_NOT_FOUND');
      await tx.factoryEbookCalendarImport.create({ data: { workspaceId, importKey, bookTitle, bookTheme } });
      const result = await tx.socialPost.createMany({ data: rows });
      await tx.factoryEbookCalendarImport.update({ where: { importKey }, data: { postCount: result.count } });
      return result.count;
    });
    return res.status(201).json({ sucesso: true, criados: created, status: 'DRAFT', aviso: 'Os 30 conteúdos foram enviados como rascunhos. Revise mídia, formato e autorização antes de agendar ou publicar.' });
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error && (error as { code?: unknown }).code === 'P2002') {
      return res.status(409).json({ sucesso: false, erro: 'FACTORY_EBOOK_CALENDAR_ALREADY_IMPORTED' });
    }
    if (error instanceof Error && error.message === 'SOCIAL_WORKSPACE_NOT_FOUND') {
      return res.status(404).json({ sucesso: false, erro: 'SOCIAL_WORKSPACE_NOT_FOUND' });
    }
    console.error('[Factory Ebook] Social calendar import error:', error instanceof Error ? error.message : 'UNKNOWN_ERROR');
    return res.status(500).json({ sucesso: false, erro: 'FACTORY_EBOOK_SOCIAL_IMPORT_FAILED' });
  }
};

export const baixarLivroPDF = async (req: Request, res: Response) => {
  const fileName = text(req.params.fileName, 180);
  const filePath = pdfGenerator.obterPdfParaDownload(fileName);
  if (!filePath) return res.status(404).json({ sucesso: false, erro: 'FACTORY_EBOOK_PDF_NOT_FOUND' });
  return res.download(filePath, fileName, error => {
    if (error && !res.headersSent) res.status(500).json({ sucesso: false, erro: 'FACTORY_EBOOK_DOWNLOAD_FAILED' });
  });
};

export const listarLivrosGerados = async (_req: Request, res: Response) => {
  try {
    const livros = await pdfGenerator.listarLivrosGerados() as any[];
    const publicBooks = livros.map(book => {
      const fileName = typeof book?.arquivoPDF === 'string' ? path.basename(book.arquivoPDF) : null;
      return { ...book, arquivoPDF: fileName, downloadEndpoint: fileName ? `/livro/${encodeURIComponent(fileName)}/download` : null,
        arquivoCapaSeparado: book?.arquivoCapaSeparado ? path.basename(String(book.arquivoCapaSeparado)) : null };
    });
    return res.json({ sucesso: true, livros: publicBooks });
  } catch (error: unknown) {
    console.error('[Factory Ebook] List books error:', error instanceof Error ? error.message : 'UNKNOWN_ERROR');
    return res.status(500).json({ sucesso: false, erro: 'FACTORY_EBOOK_LIST_FAILED' });
  }
};
