import fs from 'fs';
import path from 'path';

const kind = process.argv[2];
if (kind !== 'typecheck' && kind !== 'build') throw new Error('Check type must be typecheck or build.');
const directory = path.join(process.cwd(), '.local-state');
const file = path.join(directory, 'progress-evidence.json');
fs.mkdirSync(directory, { recursive: true });
let existing: Record<string, unknown> = {};
try { existing = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first recorded check */ }
existing[kind] = { passed: true, at: new Date().toISOString() };
fs.writeFileSync(file, JSON.stringify(existing, null, 2), { encoding: 'utf8', mode: 0o600 });
