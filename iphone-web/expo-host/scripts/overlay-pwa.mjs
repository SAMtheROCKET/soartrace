import { cpSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.resolve(project, '..', 'dist');
const target = path.resolve(project, 'dist');
if (!existsSync(path.join(target, 'index.html'))) {
  throw new Error('Expo web export must finish before overlaying Soartrace.');
}
cpSync(source, target, { recursive: true, force: true });
console.log('Soartrace Home Screen app copied into Expo web export.');
