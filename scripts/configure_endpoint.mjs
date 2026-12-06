import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const urlFlagIdx = args.indexOf('--url');
const rawUrl = urlFlagIdx !== -1 ? args[urlFlagIdx + 1] : args[0];

if (!rawUrl) {
  console.error('Usage: npm run endpoint -- --url https://your-worker.workers.dev/api/widget');
  process.exit(1);
}

let parsed;
try {
  parsed = new URL(rawUrl);
} catch {
  console.error(`Invalid URL: ${rawUrl}`);
  process.exit(1);
}

if (!parsed.pathname || parsed.pathname === '/') {
  parsed.pathname = '/api/widget';
}
const fullUrl = parsed.toString();
const origin = parsed.origin;

const manifestPath = path.join(ROOT, 'public/widget/manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.data.endpoint = fullUrl;
manifest.data.request.url = fullUrl;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

const appJsonPath = path.join(ROOT, 'app.json');
const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
const netPerm = (appJson.permissions || []).find((p) => p.name === 'network');
if (netPerm) {
  netPerm.whitelist = [origin];
}
fs.writeFileSync(appJsonPath, JSON.stringify(appJson, null, 2) + '\n', 'utf8');

console.log(`Updated widget endpoint -> ${fullUrl}`);
console.log(`Updated app.json network whitelist -> ${origin}`);
