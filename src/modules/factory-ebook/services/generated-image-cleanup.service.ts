import * as fs from 'node:fs';
import * as path from 'node:path';

export function cleanupGeneratedEbookImages(
  filePaths: string[],
  baseDirectory = path.resolve(process.cwd(), 'output', 'factory-ebook', 'imagens')
): number {
  const root = path.resolve(baseDirectory);
  let removed = 0;

  for (const candidate of filePaths) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue;

    try {
      const resolved = path.resolve(candidate);
      if (path.dirname(resolved) !== root) continue;

      const stat = fs.lstatSync(resolved);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;

      const realRoot = fs.realpathSync(root);
      const realFile = fs.realpathSync(resolved);
      if (path.dirname(realFile) !== realRoot) continue;

      fs.unlinkSync(realFile);
      removed += 1;
    } catch {
      // Missing or inaccessible files are left untouched.
    }
  }

  return removed;
}
