const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const zlib = require('node:zlib');
const WebZip = require('../app/src/main/assets/web-zip');

test('WebZip crea y lee archivos ZIP compatibles con STORE y UTF-8', async () => {
  const payload = {
    clients: [{ id: 'c1', name: 'María José' }],
    loans: [{ id: 'l1', client: 'c1', rows: [], history: [{ id: 'e1', kind: 'Entrega', photo: 'abc-123.jpg' }] }]
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const photoBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

  const zipBytes = WebZip.createZip([
    { name: 'prestamos-v1.json', data: jsonBytes },
    { name: 'abc-123.jpg', data: photoBytes }
  ]);
  const parsed = await WebZip.parseZip(zipBytes);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(parsed.get('prestamos-v1.json'))), payload);
  assert.deepEqual(parsed.get('abc-123.jpg'), photoBytes);
});

test('WebZip descomprime entradas DEFLATE generadas como Android ZipOutputStream', async () => {
  const raw = Buffer.from('{"clients":[],"loans":[]}', 'utf8');
  const deflated = zlib.deflateRawSync(raw);
  const crc = WebZip.crc32(raw);
  const name = Buffer.from('prestamos-v1.json', 'utf8');

  const local = Buffer.alloc(30 + name.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(8, 8); // DEFLATE
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(deflated.length, 18);
  local.writeUInt32LE(raw.length, 22);
  local.writeUInt16LE(name.length, 26);
  name.copy(local, 30);

  const central = Buffer.alloc(46 + name.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(deflated.length, 20);
  central.writeUInt32LE(raw.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  name.copy(central, 46);

  const cdOffset = local.length + deflated.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  const zip = Buffer.concat([local, deflated, central, eocd]);
  const parsed = await WebZip.parseZip(zip);
  assert.equal(new TextDecoder().decode(parsed.get('prestamos-v1.json')), '{"clients":[],"loans":[]}');
});

test('WebZip rechaza nombres de archivo con path traversal', async () => {
  const malicious = WebZip.createZip([{ name: '../evil.json', data: new Uint8Array([1, 2, 3]) }]);
  await assert.rejects(() => WebZip.parseZip(malicious), /inválido/);
});

test('web-bridge provee interfaz Android web-first y adapta la vista de Respaldo', () => {
  const storage = new Map();
  const el = {};
  const body = { appendChild() {}, classList: { add() {}, remove() {} } };
  const windowObj = {
    location: { protocol: 'https:', hostname: 'example.com' },
    addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    print() {}
  };
  const ctx = vm.createContext({
    window: windowObj,
    navigator: {},
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k)
    },
    document: {
      readyState: 'loading',
      documentElement: { dataset: {} },
      body,
      addEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: k => (el[k] ??= { value: '', innerHTML: '', textContent: '', hidden: false, style: {}, dataset: {} }),
      createElement: () => ({ setAttribute() {}, style: {} })
    },
    Date,
    crypto: { randomUUID: require('node:crypto').randomUUID }
  });
  ctx.window.document = ctx.document;
  ctx.window.localStorage = ctx.localStorage;

  vm.runInContext(fs.readFileSync(__dirname + '/../app/src/main/assets/web-zip.js', 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(__dirname + '/../app/src/main/assets/web-bridge.js', 'utf8'), ctx);
  assert.equal(ctx.window.Android.isWeb, true);
  ctx.Android = ctx.window.Android;
  vm.runInContext(fs.readFileSync(__dirname + '/../app/src/main/assets/ledger.js', 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(__dirname + '/../app/src/main/assets/app.js', 'utf8'), ctx);

  assert.equal(ctx.Android.save(JSON.stringify({ clients: [{ id: 'c1', name: 'Web Test' }], loans: [] })), true);
  assert.match(ctx.Android.read(), /Web Test/);

  ctx.backup();
  assert.match(el.view.innerHTML, /Descargar respaldo \(\.zip\)/);
  assert.doesNotMatch(el.view.innerHTML, /Conectar Google Drive/);
});
