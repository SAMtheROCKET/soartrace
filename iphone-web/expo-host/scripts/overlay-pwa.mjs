import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.resolve(project, '..', 'dist');
const target = path.resolve(project, 'dist');
if (!existsSync(path.join(target, 'index.html'))) {
  throw new Error('Expo web export must finish before overlaying Soartrace.');
}
cpSync(source, target, { recursive: true, force: true });
const envPath = path.resolve(project, '..', '..', '.env');
if (existsSync(envPath)) {
  const entries = Object.fromEntries(readFileSync(envPath, 'utf8').split(/\r?\n/).map(line => {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    return match ? [match[1], match[2].trim().replace(/^['"]|['"]$/g, '')] : [];
  }).filter(pair => pair.length === 2));
  const url = entries.EXPO_PUBLIC_SUPABASE_URL;
  const key = entries.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (url?.startsWith('https://') && key?.startsWith('sb_publishable_')) {
    const googleClientId = entries.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID;
    writeFileSync(path.join(target, 'supabase-config.js'), `window.SOARTRACE_SUPABASE_CONFIG = ${JSON.stringify({url, key, googleClientId})};\n`);
  }
}
console.log('Soartrace Home Screen app copied into Expo web export.');
