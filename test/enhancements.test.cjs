const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { previewPay, portfolioSummary, daysBetween } = require('../app/src/main/assets/ledger');

test('previewPay calcula desglose parcial y excedente multi-cuota sin mutar origen', () => {
  const rows = [
    { date: '2027-01-01', capital: 10000, interest: 2000 },
    { date: '2027-02-01', capital: 10000, interest: 2000 },
    { date: '2027-03-01', capital: 10000, interest: 2000 }
  ];
  const partial = previewPay(rows, 0, 5000, 1500, 'Dejar pendiente', '', 'Capital');
  assert.equal(partial.toInterest, 1500);
  assert.equal(partial.toCapital, 3500);
  assert.equal(partial.remainingOnRow, 7000);
  assert.equal(rows[0].capital, 10000);

  const over = previewPay(rows, 0, 26000, 2000, 'Dejar pendiente', '', 'Capital');
  assert.equal(over.extra, 14000);
  assert.equal(over.futureApplied.length, 2);
  assert.equal(over.futureApplied[0].capitalUsed, 10000);
  assert.equal(over.futureApplied[1].capitalUsed, 4000);
  assert.equal(over.nextRows[1].capital, 0);
  assert.equal(over.nextRows[1].interest, 2000);
  assert.equal(over.nextRows[2].capital, 6000);

  assert.throws(() => previewPay(rows, 0, 0, 0, 'Dejar pendiente', '', 'Capital'));
  assert.throws(() => previewPay(rows, 0, 50000, 2000, 'Dejar pendiente', '', 'Capital'));
});

test('portfolioSummary y daysBetween calculan capital, interés y mora exactos', () => {
  const loans = [
    {
      id: 'l1',
      rows: [
        { date: '2026-12-25', capital: 5000, interest: 1000 },
        { date: '2026-12-28', capital: 5000, interest: 1000 },
        { date: '2027-01-10', capital: 5000, interest: 1000 }
      ]
    }
  ];
  const s = portfolioSummary(loans, '2026-12-28');
  assert.equal(s.total, 18000);
  assert.equal(s.capital, 15000);
  assert.equal(s.interest, 3000);
  assert.equal(s.overdue, 6000);
  assert.equal(s.overdueCount, 1);
  assert.equal(s.dueToday, 6000);
  assert.equal(s.dueTodayCount, 1);
  assert.equal(daysBetween('2026-12-25', '2026-12-28'), 3);
});

function createAppEnv(initialData) {
  let store = JSON.stringify(initialData);
  const el = {};
  const dlgObj = {
    open: false,
    showModal() { this.open = true; },
    close() { this.open = false; }
  };
  class FixedDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : ['2026-12-28T16:00:00Z']));
    }
  }
  const env = vm.createContext({
    Date: FixedDate,
    document: {
      getElementById(k) {
        if (k === 'dlg') return dlgObj;
        return (el[k] ??= { value: '', innerHTML: '', textContent: '', hidden: false, style: {} });
      },
      querySelectorAll: () => []
    },
    Android: {
      read: () => store,
      save: s => { store = s; return true; },
      shareText: () => {}
    },
    crypto: { randomUUID: require('node:crypto').randomUUID },
    FormData: class { constructor() { return Object.entries(env.values); } }
  });
  for (const file of ['ledger', 'app', 'report']) {
    vm.runInContext(fs.readFileSync(__dirname + '/../app/src/main/assets/' + file + '.js', 'utf8'), env);
  }
  return {
    env,
    el,
    dlgObj,
    submit(v) {
      env.values = v;
      el.form.onsubmit({ preventDefault() {} });
      assert.equal(el.error.textContent, '');
    },
    data: () => JSON.parse(store)
  };
}

test('handleBack cierra diálogos, vuelve de detalle a pestaña previa y regresa a agenda', () => {
  const { env, dlgObj } = createAppEnv({
    clients: [{ id: 'c1', name: 'Carlos' }],
    loans: [{ id: 'l1', client: 'c1', label: 'P1', rows: [{ date: '2026-12-28', capital: 1000, interest: 100 }], history: [{ id: 'e1', kind: 'Entrega', amount: 1000, time: '2026-12-28T12:00:00Z', terms: { start: '2026-12-28' } }] }]
  });
  env.clients();
  env.detail('l1');
  env.adjust(0);
  assert.equal(dlgObj.open, true);
  assert.equal(env.handleBack(), true);
  assert.equal(dlgObj.open, false);
  assert.equal(env.handleBack(), true); // detail -> clients
  assert.equal(env.handleBack(), true); // clients -> agenda
  assert.equal(env.handleBack(), false); // root agenda -> prompt exit
});

test('Edición y eliminación segura de clientes, y anulación de Cambio de acuerdo y préstamo erróneo', () => {
  const app = createAppEnv({
    clients: [
      { id: 'c1', name: 'Ana', phone: '71112233', ci: '111' },
      { id: 'c2', name: 'Beto', phone: '', ci: '' }
    ],
    loans: [
      {
        id: 'l1',
        client: 'c1',
        concept: 'Tienda',
        label: 'Préstamo de Bs 100.00 · 2026-12-01',
        rows: [{ date: '2026-12-30', capital: 10000, interest: 500 }],
        history: [{ id: 'e1', kind: 'Entrega', amount: 10000, time: '2026-12-01T12:00:00Z', terms: { start: '2026-12-01' } }]
      }
    ]
  });

  // Editar cliente
  app.env.editClient('c1');
  app.submit({ name: 'Ana María', phone: '70000001', ci: '111 LP' });
  assert.equal(app.data().clients[0].name, 'Ana María');

  // Eliminar cliente sin préstamos (c2) y bloquear eliminación de cliente con préstamo (c1)
  app.env.deleteClient('c1');
  assert.equal(app.data().clients.length, 2);
  app.env.deleteClient('c2');
  assert.equal(app.data().clients.length, 1);

  // Modificar acuerdo y luego anularlo
  app.env.detail('l1');
  app.env.adjust(0);
  app.submit({ date: '2027-01-15', interest: '8.00', note: 'Prórroga' });
  assert.equal(app.data().loans[0].rows[0].interest, 800);
  app.env.undo();
  app.submit({ note: 'Error en fecha' });
  assert.equal(app.data().loans[0].rows[0].interest, 500);
  assert.equal(app.data().loans[0].rows[0].date, '2026-12-30');

  // Anular préstamo erróneo sin cobros
  app.env.removeWrongLoan();
  app.submit({ confirmText: 'ELIMINAR' });
  assert.equal(app.data().loans.length, 0);
});

test('Filtro de clientes Activos vs Saldados y texto compartible de préstamo', () => {
  const app = createAppEnv({
    clients: [
      { id: 'c1', name: 'Zulema' },
      { id: 'c2', name: 'Alberto' }
    ],
    loans: [
      { id: 'l1', client: 'c1', concept: 'Moto', label: 'P1', rows: [{ date: '2026-12-20', capital: 5000, interest: 500 }], history: [{ id: 'e1', kind: 'Entrega', amount: 5000, time: '2026-12-01T12:00:00Z', terms: { start: '2026-12-01' } }] },
      { id: 'l2', client: 'c2', concept: 'Capital', label: 'P2', rows: [], history: [{ id: 'e2', kind: 'Entrega', amount: 3000, time: '2026-12-01T12:00:00Z', terms: { start: '2026-12-01' } }] }
    ]
  });

  app.env.clients('active');
  assert.match(app.el.clientResults.innerHTML, /Zulema/);
  assert.doesNotMatch(app.el.clientResults.innerHTML, /Alberto/);

  app.env.clients('settled');
  assert.match(app.el.clientResults.innerHTML, /Alberto/);
  assert.doesNotMatch(app.el.clientResults.innerHTML, /Zulema/);

  const summaryText = app.env.buildLoanShareText(app.data().loans[0], app.data().clients[0], app.env.loanStats(app.data().loans[0], '2026-12-28'));
  assert.match(summaryText, /Concepto: Moto/);
  assert.match(summaryText, /Saldo pendiente: Bs 55\.00/);
});

test('Propuesta UI open-ui: anillos de progreso, avatares y controles rápidos de préstamo', () => {
  const app = createAppEnv({
    clients: [{ id: 'c1', name: 'María Elena López' }],
    loans: [{
      id: 'l1',
      client: 'c1',
      label: 'Préstamo de Bs 100.00 · 2026-12-01',
      rows: [{ date: '2026-12-20', capital: 5000, interest: 500 }],
      history: [{ id: 'e1', kind: 'Entrega', amount: 10000, time: '2026-12-01T12:00:00Z', terms: { start: '2026-12-01' } }]
    }]
  });

  app.env.agenda();
  assert.match(app.el.view.innerHTML, /class="progressRing onHero"/);
  assert.match(app.el.view.innerHTML, /Cartera al día: 0%/);
  assert.match(app.el.view.innerHTML, /Desarrollado por:/);
  assert.match(app.el.view.innerHTML, /helptech_lp\.png/);

  app.env.clients();
  assert.match(app.el.clientResults.innerHTML, /class="clientAvatar danger"[^>]*>ML</);

  app.env.detail('l1');
  assert.match(app.el.view.innerHTML, /Capital recuperado: 50%/);

  assert.equal(app.env.clientInitials('  Juan   Carlos  Pérez '), 'JP');
});

test('Menú ⋮ se cierra al navegar o pulsar Atrás y alterna modo claro/oscuro', () => {
  let savedTheme = null;
  let sysDark = false;
  let store = JSON.stringify({ clients: [], loans: [] });
  const el = {
    optionsMenu: { open: false },
    themeToggleBtn: { textContent: '', setAttribute() {} }
  };
  const meta = { content: 'light dark' };
  const root = { dataset: {} };
  const env = vm.createContext({
    Date,
    window: { matchMedia: () => ({ matches: sysDark, addEventListener() {} }) },
    document: {
      documentElement: root,
      querySelector: s => (s === 'meta[name="color-scheme"]' ? meta : null),
      getElementById: k => (el[k] ??= { value: '', innerHTML: '', textContent: '', hidden: false, style: {} }),
      querySelectorAll: () => []
    },
    Android: {
      read: () => store,
      save: s => { store = s; return true; },
      setTheme: t => { savedTheme = t; }
    },
    crypto: { randomUUID: require('node:crypto').randomUUID }
  });
  for (const file of ['ledger', 'app']) {
    vm.runInContext(fs.readFileSync(__dirname + '/../app/src/main/assets/' + file + '.js', 'utf8'), env);
  }

  // Menú abierto se cierra al navegar o con handleBack()
  el.optionsMenu.open = true;
  assert.equal(env.handleBack(), true);
  assert.equal(el.optionsMenu.open, false);

  el.optionsMenu.open = true;
  env.clients();
  assert.equal(el.optionsMenu.open, false);

  // Alternar a modo oscuro (cuando el sistema está en claro)
  assert.equal(el.themeToggleBtn.textContent, 'Modo oscuro');
  el.optionsMenu.open = true;
  env.toggleTheme();
  assert.equal(el.optionsMenu.open, false);
  assert.equal(root.dataset.theme, 'dark');
  assert.equal(meta.content, 'dark');
  assert.equal(savedTheme, 'dark');
  assert.equal(el.themeToggleBtn.textContent, 'Modo claro');
  assert.equal(JSON.parse(store).theme, 'dark');

  // Volver a modo claro (coincide con el sistema, regresa a automático)
  env.toggleTheme();
  assert.equal(root.dataset.theme, undefined);
  assert.equal(meta.content, 'light dark');
  assert.equal(savedTheme, 'auto');
  assert.equal(el.themeToggleBtn.textContent, 'Modo oscuro');
});

test('Perfil sincroniza permiso de capturas y Respaldo expone guía OAuth con SHA-1', () => {
  let screenshotFlag = null;
  let store = JSON.stringify({ clients: [], loans: [] });
  const el = {};
  const ctx = vm.createContext({
    Date,
    document: {
      getElementById: k => (el[k] ??= { value: '', innerHTML: '', textContent: '', hidden: false, style: {}, dataset: {} }),
      querySelectorAll: () => []
    },
    Android: {
      read: () => store,
      save: s => { store = s; return true; },
      status: () => 'Sin copia',
      signingSha1: () => 'FF:FA:EC:2C',
      appId: () => 'bo.prestamos.local',
      copyText: () => {},
      setAllowScreenshots: v => { screenshotFlag = v; },
      initialSetupDone: () => true
    },
    crypto: { randomUUID: require('node:crypto').randomUUID }
  });
  for (const file of ['ledger', 'app', 'profile']) {
    vm.runInContext(fs.readFileSync(__dirname + '/../app/src/main/assets/' + file + '.js', 'utf8'), ctx);
  }

  ctx.storeOwner({ name: 'Jared', business: '', phone: '', tone: 'Arena', allowScreenshots: 'on' });
  assert.equal(screenshotFlag, true);
  assert.equal(JSON.parse(store).profile.allowScreenshots, true);

  ctx.backup();
  assert.match(el.view.innerHTML, /FF:FA:EC:2C/);
  assert.match(el.view.innerHTML, /helptech_lp_dark\.png/);
});
