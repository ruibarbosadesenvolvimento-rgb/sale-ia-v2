import PDFDocument = require('pdfkit');
import * as fs from 'fs';
import * as path from 'path';

type EbookImage = string | { filePath?: string };

type EbookConfig = {
  titulo: string;
  subtitulo?: string;
  autor?: string;
  tema?: string;
  tamanho?: '8.5x11' | '6x9' | '8x10';
  numeroPaginas?: number;
  capaDura?: boolean;
  imagens?: EbookImage[];
  promptsImagem?: string[];
  coverPath?: string;
};

const OUTPUT_DIR = path.resolve(process.cwd(), 'output', 'factory-ebook');
const IMAGE_DIR = path.join(OUTPUT_DIR, 'imagens');
const COVER_DIR = path.join(OUTPUT_DIR, 'capas');
const ALLOWED_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

export function resolveEbookAssetPath(value: string, kind: 'image' | 'cover' = 'image'): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const allowedDir = kind === 'cover' ? COVER_DIR : IMAGE_DIR;
  const allowedExtensions = ALLOWED_IMAGE_EXTENSIONS;
  try {
    const candidate = path.isAbsolute(value) ? path.resolve(value) : path.resolve(process.cwd(), value);
    const allowedRealDir = fs.existsSync(allowedDir) ? fs.realpathSync(allowedDir) : null;
    if (!allowedRealDir) return null;
    const realPath = fs.realpathSync(candidate);
    const relative = path.relative(allowedRealDir, realPath);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
    if (!allowedExtensions.has(path.extname(realPath).toLowerCase())) return null;
    if (!fs.statSync(realPath).isFile()) return null;
    return realPath;
  } catch {
    return null;
  }
}

export class PDFGeneratorService {
  async gerarLivroColorir(config: EbookConfig) {
    try {
      const baseDir = OUTPUT_DIR;
      fs.mkdirSync(baseDir, { recursive: true });
      fs.mkdirSync(IMAGE_DIR, { recursive: true });

      const titulo = typeof config.titulo === 'string' ? config.titulo.trim().slice(0, 200) : '';
      if (!titulo) return { sucesso: false, erro: 'Título do livro é obrigatório' };

      const safeName = titulo.normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/gi, '_')
        .replace(/^_+|_+$/g, '')
        .toLowerCase().slice(0, 100) || 'ebook';
      const fileName = safeName + '_' + Date.now().toString(36);
      const pdfPath = path.join(baseDir, fileName + '.pdf');
      const metadataPath = path.join(baseDir, fileName + '_metadata.json');

      const tamanhos: Record<NonNullable<EbookConfig['tamanho']>, [number, number]> = {
        '8.5x11': [612, 792],
        '6x9': [432, 648],
        '8x10': [576, 720]
      };
      const tamanho = config.tamanho && config.tamanho in tamanhos ? config.tamanho : '8.5x11';
      const [width, height] = tamanhos[tamanho];

      const autor = typeof config.autor === 'string' ? config.autor.trim().slice(0, 120) || 'RB Factory' : 'RB Factory';
      const tema = typeof config.tema === 'string' ? config.tema.trim().slice(0, 120) : '';
      const numRaw = Number(config.numeroPaginas);
      const numPaginas = Math.max(1, Math.min(200, Number.isFinite(numRaw) ? Math.floor(numRaw) : 10));
      const imagens = Array.isArray(config.imagens) ? config.imagens.slice(0, numPaginas) : [];
      const prompts = Array.isArray(config.promptsImagem)
        ? config.promptsImagem.slice(0, numPaginas).map(p => typeof p === 'string' ? p.slice(0, 2000) : '')
        : [];

      const imagePaths: Array<string | null> = [];
      for (const rawImage of imagens) {
        const rawPath = typeof rawImage === 'string' ? rawImage : rawImage?.filePath;
        if (!rawPath) {
          imagePaths.push(null);
          continue;
        }
        const resolvedImage = resolveEbookAssetPath(rawPath, 'image');
        if (!resolvedImage) return { sucesso: false, erro: 'FACTORY_EBOOK_IMAGE_PATH_INVALID' };
        imagePaths.push(resolvedImage);
      }

      let validatedCoverPath: string | null = null;
      if (config.coverPath) {
        fs.mkdirSync(COVER_DIR, { recursive: true });
        validatedCoverPath = resolveEbookAssetPath(config.coverPath, 'cover');
        if (!validatedCoverPath) return { sucesso: false, erro: 'FACTORY_EBOOK_COVER_PATH_INVALID' };
      }

      const doc = new PDFDocument({
        size: [width, height],
        margins: { top: 36, bottom: 36, left: 36, right: 36 },
        info: { Title: titulo, Author: autor }
      });

      const stream = fs.createWriteStream(pdfPath);
      doc.pipe(stream);

      doc.fontSize(14).text('Este livro pertence a:', { align: 'center' });
      doc.moveDown(2);
      doc.fontSize(24).text('_________________________________', { align: 'center' });

      for (let i = 1; i <= numPaginas; i++) {
        doc.addPage();
        const imagePath = imagePaths[i - 1] || null;

        if (imagePath) {
          doc.image(imagePath, 54, 54, { fit: [width - 108, height - 108], align: 'center', valign: 'center' });
        } else {
          doc.rect(72, 72, width - 144, height - 144).stroke('#cccccc');
          doc.fontSize(16).fillColor('#777777').text('Página de colorir ' + i, { align: 'center' });
          doc.moveDown();
          doc.fontSize(10).fillColor('#444444').text(prompts[i - 1] || tema, { align: 'center', width: width - 120 });
        }
        doc.fontSize(8).fillColor('#666666').text(String(i), 0, height - 30, { align: 'center', width });
      }

      doc.end();

      return new Promise((resolve, reject) => {
        stream.on('finish', () => {
          const allImagesPresent = imagePaths.length >= numPaginas && imagePaths.every(Boolean);
          const metadata = {
            titulo,
            subtitulo: typeof config.subtitulo === 'string' ? config.subtitulo.slice(0, 300) : '',
            autor,
            tema,
            paginas: numPaginas + 1,
            tamanho,
            capa: config.capaDura ? 'Capa dura' : 'Capa comum',
            encadernacaoSolicitada: config.capaDura ? 'Capa Dura' : 'Capa Mole',
            capaIncluidaNoInteriorPDF: false,
            arquivoCapaSeparado: validatedCoverPath,
            arquivoPDF: pdfPath,
            promptsImagem: prompts,
            checklist: [
              'PDF de miolo gerado pelo pipeline',
              allImagesPresent ? 'Todas as páginas receberam imagens validadas' : 'Algumas páginas ainda usam briefing/prompts',
              validatedCoverPath ? 'Arte frontal de capa separada gerada; não está embutida no PDF de miolo e ainda precisa ser composta em capa completa com lombada e sangria conforme o template KDP' : 'Arte de capa ainda precisa ser criada e validada separadamente',
              'Preço KDP não foi estimado: deve ser definido após validar custos, páginas e mercado',
              'Publicação KDP requer credenciais e confirmação de publicação'
            ],
            status: allImagesPresent && Boolean(validatedCoverPath) ? 'READY_FOR_REVIEW' : 'REVIEW_REQUIRED'
          };
          fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2));
          resolve({ sucesso: true, pdfPath, metadataPath, metadata });
        });
        stream.on('error', () => reject({ sucesso: false, erro: 'FACTORY_EBOOK_PDF_STREAM_FAILED' }));
      });
    } catch (error: unknown) {
      console.error('[PDFGenerator] Error:', error instanceof Error ? error.message : 'UNKNOWN_ERROR');
      return { sucesso: false, erro: 'FACTORY_EBOOK_PDF_FAILED' };
    }
  }

  obterCapaParaDownload(fileName: string): string | null {
    if (typeof fileName !== 'string' || fileName !== path.basename(fileName) || !/^[a-z0-9_-]+\.png$/i.test(fileName)) return null;
    try {
      const root = fs.realpathSync(COVER_DIR);
      const candidate = fs.realpathSync(path.join(root, fileName));
      const relative = path.relative(root, candidate);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || path.extname(candidate).toLowerCase() !== '.png' || !fs.statSync(candidate).isFile()) return null;
      const metadataFiles = fs.readdirSync(OUTPUT_DIR).filter(name => /^[a-z0-9_-]+_metadata\.json$/i.test(name));
      const hasMetadata = metadataFiles.some(name => {
        try {
          const metadata = JSON.parse(fs.readFileSync(path.join(OUTPUT_DIR, name), 'utf8'));
          return typeof metadata.arquivoCapaSeparado === 'string' && path.resolve(metadata.arquivoCapaSeparado) === candidate;
        } catch { return false; }
      });
      return hasMetadata ? candidate : null;
    } catch {
      return null;
    }
  }

  obterPdfParaDownload(fileName: string): string | null {
    if (typeof fileName !== 'string' || fileName !== path.basename(fileName) || !/^[a-z0-9_]+\.pdf$/i.test(fileName)) return null;
    try {
      const root = fs.realpathSync(OUTPUT_DIR);
      const candidate = fs.realpathSync(path.join(root, fileName));
      const relative = path.relative(root, candidate);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || path.extname(candidate).toLowerCase() !== '.pdf' || !fs.statSync(candidate).isFile()) return null;
      const metadataPath = path.join(root, fileName.replace(/\.pdf$/i, '_metadata.json'));
      const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
      if (typeof metadata.arquivoPDF !== 'string' || path.resolve(metadata.arquivoPDF) !== candidate) return null;
      return candidate;
    } catch {
      return null;
    }
  }

  async listarLivrosGerados() {
    const baseDir = OUTPUT_DIR;
    if (!fs.existsSync(baseDir)) return [];
    const arquivos = fs.readdirSync(baseDir).filter(f => f.endsWith('_metadata.json')).slice(0, 500);
    const livros: unknown[] = [];
    for (const arquivo of arquivos) {
      try {
        livros.push(JSON.parse(fs.readFileSync(path.join(baseDir, arquivo), 'utf-8')) as unknown);
      } catch (error: unknown) {
        console.warn(`[PDFGenerator] Metadata ignorada (${arquivo}): ${error instanceof Error ? error.message : 'JSON_INVALID'}`);
      }
    }
    return livros;
  }
}
