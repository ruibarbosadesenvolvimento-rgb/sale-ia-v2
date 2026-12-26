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
});
