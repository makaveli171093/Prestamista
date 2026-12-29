import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '../app/src/main/assets');
const OUT_DIR = path.resolve(__dirname, '../dist-web');

const FILES = [
  'index.html',
  'style.css',
  'web-zip.js',
  'web-bridge.js',
  'ledger.js',
  'app.js',
  'report.js',
  'profile.js',
  'dolar.png',
  'helptech_lp.png',
  'helptech_lp_dark.png',
  'manifest.webmanifest',
  'sw.js'
];

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
for (const file of FILES) {
  fs.copyFileSync(path.join(ASSETS_DIR, file), path.join(OUT_DIR, file));
}
console.log(`Paquete Web PWA generado en ${OUT_DIR} (${FILES.length} archivos).`);
