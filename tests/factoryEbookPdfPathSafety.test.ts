import * as fs from 'fs';
import * as path from 'path';
import { PDFGeneratorService, resolveEbookAssetPath } from '../src/modules/factory-ebook/services/pdf-generator.service';

describe('Factory Ebook PDF asset path safety', () => {
  const outputDir = path.resolve(process.cwd(), 'output', 'factory-ebook');
  const imageDir = path.join(outputDir, 'imagens');
  const coverDir = path.join(outputDir, 'capas');

  beforeAll(() => {
    fs.mkdirSync(imageDir, { recursive: true });
    fs.mkdirSync(coverDir, { recursive: true });
  });

  it('accepts only existing image files inside the dedicated images directory', () => {
    const imagePath = path.join(imageDir, 'test-asset-' + Date.now() + '.png');
    fs.writeFileSync(imagePath, Buffer.from('test-image'));
    try {
      expect(resolveEbookAssetPath(imagePath, 'image')).toBe(fs.realpathSync(imagePath));
      expect(resolveEbookAssetPath(path.resolve(process.cwd(), 'package.json'), 'image')).toBeNull();
      expect(resolveEbookAssetPath(path.join(imageDir, '..', '..', '..', 'package.json'), 'image')).toBeNull();
    } finally {
      fs.unlinkSync(imagePath);
    }
  });

  it('rejects non-image extensions and paths outside the cover directory', () => {
    const textPath = path.join(imageDir, 'not-an-image-' + Date.now() + '.txt');
    fs.writeFileSync(textPath, 'not an image');
    try {
      expect(resolveEbookAssetPath(textPath, 'image')).toBeNull();
      expect(resolveEbookAssetPath(path.resolve(process.cwd(), 'package.json'), 'cover')).toBeNull();
    } finally {
      fs.unlinkSync(textPath);
    }
  });

  it('rejects a server file path instead of embedding it in the PDF', async () => {
    const service = new PDFGeneratorService();
    const result = await service.gerarLivroColorir({
      titulo: 'Path Traversal Test ' + Date.now(),
      tema: 'Teste',
      numeroPaginas: 1,
      imagens: [path.resolve(process.cwd(), 'package.json')],
    });

    expect(result).toMatchObject({ sucesso: false, erro: 'FACTORY_EBOOK_IMAGE_PATH_INVALID' });
  });
  it('reports the actual interior page count and never invents KDP pricing', async () => {
    const service = new PDFGeneratorService();
    const result: any = await service.gerarLivroColorir({
      titulo: 'Metadata Check ' + Date.now(),
      tema: 'Animais',
      numeroPaginas: 2,
      imagens: [],
      promptsImagem: ['animal 1', 'animal 2'],
    });

    try {
      expect(result.sucesso).toBe(true);
      expect(result.metadata.paginas).toBe(3);
      expect(result.metadata.capaIncluidaNoInteriorPDF).toBe(false);
      expect(result.metadata.status).toBe('REVIEW_REQUIRED');
      expect(result.metadata).not.toHaveProperty('precoSugerido');
      expect(fs.existsSync(result.pdfPath)).toBe(true);
    } finally {
      if (result.pdfPath && fs.existsSync(result.pdfPath)) fs.unlinkSync(result.pdfPath);
      if (result.metadataPath && fs.existsSync(result.metadataPath)) fs.unlinkSync(result.metadataPath);
    }
  });


  it('uses distinct output files for concurrent books with the same title', async () => {
    const service = new PDFGeneratorService();
    const title = 'Concurrent Output ' + Date.now();
    const [first, second]: any[] = await Promise.all([
      service.gerarLivroColorir({ titulo: title, tema: 'Teste', numeroPaginas: 1, imagens: [] }),
      service.gerarLivroColorir({ titulo: title, tema: 'Teste', numeroPaginas: 1, imagens: [] }),
    ]);

    try {
      expect(first.sucesso).toBe(true);
      expect(second.sucesso).toBe(true);
      expect(first.pdfPath).not.toBe(second.pdfPath);
      expect(first.metadataPath).not.toBe(second.metadataPath);
      expect(fs.existsSync(first.pdfPath)).toBe(true);
      expect(fs.existsSync(second.pdfPath)).toBe(true);
    } finally {
      for (const result of [first, second]) {
        if (result?.pdfPath && fs.existsSync(result.pdfPath)) fs.unlinkSync(result.pdfPath);
        if (result?.metadataPath && fs.existsSync(result.metadataPath)) fs.unlinkSync(result.metadataPath);
      }
    }
  });

  it('allows downloads only for a generated PDF paired with its metadata', async () => {
    const service = new PDFGeneratorService();
    const result: any = await service.gerarLivroColorir({
      titulo: 'Download Safety ' + Date.now(),
      tema: 'Teste',
      numeroPaginas: 1,
      imagens: [],
      promptsImagem: ['teste'],
    });
    try {
      const fileName = path.basename(result.pdfPath);
      expect(service.obterPdfParaDownload(fileName)).toBe(fs.realpathSync(result.pdfPath));
      expect(service.obterPdfParaDownload('../package.json')).toBeNull();
      expect(service.obterPdfParaDownload('package.json')).toBeNull();
      expect(service.obterPdfParaDownload(fileName + '.other')).toBeNull();
    } finally {
      if (result.pdfPath && fs.existsSync(result.pdfPath)) fs.unlinkSync(result.pdfPath);
      if (result.metadataPath && fs.existsSync(result.metadataPath)) fs.unlinkSync(result.metadataPath);
    }
  });

});
