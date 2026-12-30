const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('ios-bridge expone puente Android compatible y adapta Respaldo iOS', () => {
  const messages = [];
  const el = {};
  const windowObj = {
    __PRESTAMOS_IOS_BOOT__: {
      ledger: JSON.stringify({ clients: [{ id: 'c1', name: 'Sofía' }], loans: [] }),
      initialSetupDone: true,
      hasPin: true,
      theme: 'auto',
      allowScreenshots: false
    },
    webkit: {
      messageHandlers: {
        prestamos: { postMessage: msg => messages.push(msg) }
      }
    },
    matchMedia: () => ({ matches: false, addEventListener() {} })
  };

  const ctx = vm.createContext({
    window: windowObj,
    document: {
      documentElement: { dataset: {} },
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: k => (el[k] ??= { value: '', innerHTML: '', textContent: '', hidden: false, style: {}, dataset: {} })
    },
    Date,
    crypto: { randomUUID: require('node:crypto').randomUUID }
  });

  vm.runInContext(fs.readFileSync(path.join(__dirname, '../app/src/main/assets/ios-bridge.js'), 'utf8'), ctx);
  assert.equal(ctx.window.Android.isIOS, true);
  assert.equal(ctx.window.Android.hasAccessPin(), true);
  assert.equal(ctx.window.Android.initialSetupDone(), true);

  ctx.Android = ctx.window.Android;
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../app/src/main/assets/ledger.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../app/src/main/assets/app.js'), 'utf8'), ctx);

  ctx.Android.save('{"clients":[],"loans":[]}');
  ctx.Android.setTheme('dark');
  ctx.Android.setAllowScreenshots(true);
  ctx.Android.attach('l1', 'e1');

  assert.deepEqual(messages.map(m => m.action), ['save', 'setTheme', 'setAllowScreenshots', 'attach']);
  assert.equal(messages[2].allow, true);

  ctx.backup();
  assert.match(el.view.innerHTML, /Guardar copia en Archivos \/ iCloud/);
  assert.doesNotMatch(el.view.innerHTML, /Conectar Google Drive/);
});

test('Assets de iOS coinciden exactamente con app/src/main/assets', () => {
  const srcDir = path.join(__dirname, '../app/src/main/assets');
  const iosDir = path.join(__dirname, '../ios/MisPrestamos/MisPrestamos/assets');
  for (const file of ['index.html', 'style.css', 'ios-bridge.js', 'ledger.js', 'app.js', 'report.js', 'profile.js']) {
    assert.equal(
      fs.readFileSync(path.join(iosDir, file), 'utf8'),
      fs.readFileSync(path.join(srcDir, file), 'utf8'),
      `${file} desincronizado en iOS`
    );
  }
});
