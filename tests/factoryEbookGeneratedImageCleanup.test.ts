import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { cleanupGeneratedEbookImages } from '../src/modules/factory-ebook/services/generated-image-cleanup.service';

describe('Factory Ebook generated image cleanup', () => {
  let root: string;
  let outside: string;

  beforeEach(() => {
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-ebook-cleanup-'));
    root = path.join(temporary, 'imagens');
    fs.mkdirSync(root, { recursive: true });
    outside = path.join(temporary, 'user-upload.png');
    fs.writeFileSync(outside, 'user-owned');
  });

  afterEach(() => {
    fs.rmSync(path.dirname(root), { recursive: true, force: true });
  });

  it('removes only tracked generated files directly inside the generated-image directory', () => {
    const generated = path.join(root, 'generated-unique.png');
    fs.writeFileSync(generated, 'generated');

    expect(cleanupGeneratedEbookImages([generated], root)).toBe(1);
    expect(fs.existsSync(generated)).toBe(false);
    expect(fs.readFileSync(outside, 'utf8')).toBe('user-owned');
  });

  it('does not remove user files, nested files, or paths outside the generated directory', () => {
    const nestedDirectory = path.join(root, 'nested');
    fs.mkdirSync(nestedDirectory);
    const nested = path.join(nestedDirectory, 'keep.png');
    fs.writeFileSync(nested, 'keep');

    expect(cleanupGeneratedEbookImages([outside, nested], root)).toBe(0);
    expect(fs.existsSync(outside)).toBe(true);
    expect(fs.existsSync(nested)).toBe(true);
  });

  it('does not follow symlinks to files outside the generated directory', () => {
    const target = path.join(root, 'linked.png');
    try {
      fs.symlinkSync(outside, target);
    } catch {
      return;
    }

    expect(cleanupGeneratedEbookImages([target], root)).toBe(0);
    expect(fs.existsSync(outside)).toBe(true);
    expect(fs.lstatSync(target).isSymbolicLink()).toBe(true);
  });
});
