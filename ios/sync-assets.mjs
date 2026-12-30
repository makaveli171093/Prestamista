import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC_ASSETS = path.join(ROOT, 'app/src/main/assets');
const SRC_RES = path.join(ROOT, 'app/src/main/res/drawable-nodpi');
const IOS_APP = path.join(ROOT, 'ios/MisPrestamos/MisPrestamos');
const IOS_ASSETS = path.join(IOS_APP, 'assets');

const WEB_FILES = [
  'index.html',
  'style.css',
  'ios-bridge.js',
  'ledger.js',
  'app.js',
  'report.js',
  'profile.js',
  'dolar.png',
  'helptech_lp.png',
  'helptech_lp_dark.png'
];

fs.rmSync(IOS_ASSETS, { recursive: true, force: true });
fs.mkdirSync(IOS_ASSETS, { recursive: true });
for (const f of WEB_FILES) {
  fs.copyFileSync(path.join(SRC_ASSETS, f), path.join(IOS_ASSETS, f));
}

fs.copyFileSync(
  path.join(SRC_RES, 'arena_dolar.png'),
  path.join(IOS_APP, 'Assets.xcassets/arena_dolar.imageset/arena_dolar.png')
);
fs.copyFileSync(
  path.join(SRC_RES, 'helptech_lp.png'),
  path.join(IOS_APP, 'Assets.xcassets/helptech_lp.imageset/helptech_lp.png')
);
fs.copyFileSync(
  path.join(SRC_RES, 'helptech_lp_dark.png'),
  path.join(IOS_APP, 'Assets.xcassets/helptech_lp_dark.imageset/helptech_lp_dark.png')
);

console.log(`Assets sincronizados para iOS en ${IOS_ASSETS} (${WEB_FILES.length} archivos).`);
