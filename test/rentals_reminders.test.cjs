const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { nextMonthlyDate, rentalSummary, collectDueReminders } = require('../app/src/main/assets/ledger');
const { reportEntries } = require('../app/src/main/assets/report');

function createAppEnv(initialData) {
  let store = JSON.stringify(initialData);
  const el = {};
  const dlgObj = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  let checkCount = 0;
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
        return (el[k] ??= { value: '', innerHTML: '', textContent: '', hidden: false, style: {}, dataset: {}, elements: {} });
      },
      querySelectorAll: () => [],
      querySelector: () => null,
      documentElement: { dataset: {} },
      body: { classList: { add() {}, remove() {} } }
    },
    Android: {
      read: () => store,
      save: s => { store = s; return true; },
      shareText: () => {},
      checkReminders: () => { checkCount++; }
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
    getCheckCount: () => checkCount,
    submit(v) {
      env.values = v;
      el.form.onsubmit({ preventDefault() {} });
      assert.equal(el.error.textContent, '');
    },
    data: () => JSON.parse(store)
  };
}

test('nextMonthlyDate ajusta fin de mes correctamente (31 ene -> 28 feb)', () => {
  assert.equal(nextMonthlyDate(31, '2026-01-31'), '2026-02-28');
  assert.equal(nextMonthlyDate(31, '2024-01-31'), '2024-02-29');
  assert.equal(nextMonthlyDate(15, '2026-12-15'), '2027-01-15');
});

test('collectDueReminders genera avisos para hoy y un día antes con nombre y monto exacto', () => {
  const data = {
    clients: [{ id: 'c1', name: 'Carlos Quispe', phone: '71234567' }],
    loans: [{
      id: 'l1',
      client: 'c1',
      concept: 'Moto',
      rows: [
        { date: '2026-12-28', capital: 20000, interest: 5000 },
        { date: '2026-12-29', capital: 15000, interest: 0 },
        { date: '2026-12-30', capital: 15000, interest: 0 }
      ],
      history: []
    }],
    rentals: [
      {
        id: 'r1',
        tenant: { name: 'Lucía Mamani', phone: '76543210', unit: 'Depto 2B' },
        monthlyAmount: 180000,
        billingDay: 29,
        nextDueDate: '2026-12-29',
        pendingAmount: 180000,
        active: true,
        history: []
      },
      {
        id: 'r2',
        tenant: { name: 'Pedro Inactivo' },
        monthlyAmount: 90000,
        billingDay: 28,
        nextDueDate: '2026-12-28',
        pendingAmount: 90000,
        active: false,
        history: []
      }
    ]
  };

  const rSum = rentalSummary(data.rentals, '2026-12-28');
  assert.equal(rSum.total, 180000);
  assert.equal(rSum.activeCount, 1);

  const alerts = collectDueReminders(data, '2026-12-28');
  assert.equal(alerts.length, 3);
  assert.equal(alerts[0].timing, 'today');
  assert.match(alerts[0].message, /Carlos Quispe.*Bs 250\.00.*hoy/);
  const rentalAlert = alerts.find(a => a.kind === 'rental');
  assert.ok(rentalAlert);
  assert.equal(rentalAlert.timing, 'tomorrow');
  assert.match(rentalAlert.message, /Mañana toca cobrar Bs 1800\.00 de alquiler a Lucía Mamani/);
});

test('Flujo completo de alquiler: registro, agenda combinada, cobro parcial y completo, anulación', () => {
  const app = createAppEnv({
    clients: [{ id: 'c1', name: 'María', phone: '70000001' }],
    loans: [{ id: 'l1', client: 'c1', label: 'P', rows: [{ date: '2026-12-28', capital: 5000, interest: 0 }], history: [] }],
    rentals: []
  });

  app.env.newRental();
  app.submit({
    monthlyAmount: '1200.00',
    name: 'Juan Pérez',
    ci: '4567890 LP',
    phone: '77712345',
    unit: 'Cuarto 3',
    notes: 'Garantía 1 mes',
    startDate: '2026-12-01',
    nextDueDate: '2026-12-29',
    billingDay: '29'
  });

  let saved = app.data();
  assert.equal(saved.rentals.length, 1);
  assert.equal(saved.rentals[0].pendingAmount, 120000);
  assert.ok(app.getCheckCount() >= 1);

  app.env.agenda(false);
  const agendaHtml = app.el.view.innerHTML;
  assert.match(agendaHtml, /Recordatorios \(hoy y mañana\)/);
  assert.match(agendaHtml, /Juan Pérez/);
  assert.match(agendaHtml, /Bs 1200\.00/);
  assert.match(agendaHtml, /María debe pagar Bs 50\.00 hoy/);

  app.env.agenda(true);
  assert.match(app.el.view.innerHTML, /Por cobrar · Bs 1200\.00/);

  const rid = saved.rentals[0].id;
  app.env.payRental(rid, false);
  app.submit({ received: '400', partialMode: 'Dejar saldo pendiente', note: 'Adelanto' });
  saved = app.data();
  assert.equal(saved.rentals[0].pendingAmount, 80000);
  assert.equal(saved.rentals[0].nextDueDate, '2026-12-29');

  app.env.payRental(rid, false);
  app.submit({ received: '800', partialMode: 'Dejar saldo pendiente', note: 'Saldo mes' });
  saved = app.data();
  assert.equal(saved.rentals[0].pendingAmount, 120000);
  assert.equal(saved.rentals[0].nextDueDate, '2027-01-29');

  app.env.undoRental(rid);
  app.submit({ note: 'Error de monto' });
  saved = app.data();
  assert.equal(saved.rentals[0].pendingAmount, 80000);
  assert.equal(saved.rentals[0].nextDueDate, '2026-12-29');

  const repAll = reportEntries(saved, {});
  const repRentals = reportEntries(saved, { type: 'rentals' });
  assert.equal(repAll.collected, 40000);
  assert.equal(repRentals.entries.length, 4); // Inicio, 2 cobros, 1 anulación
});

test('Navegación principal muestra Agenda, Préstamos y Alquileres y mueve Reportes al menú', () => {
  const html = fs.readFileSync(__dirname + '/../app/src/main/assets/index.html', 'utf8');
  assert.match(html, /id="optionsMenu"[\s\S]*reports\(\)/);
  assert.match(html, /<nav[\s\S]*data-tab="agenda"[\s\S]*Agenda/);
  assert.match(html, /<nav[\s\S]*data-tab="clients"[\s\S]*Préstamos/);
  assert.match(html, /<nav[\s\S]*data-tab="rentals"[\s\S]*Alquileres/);
  assert.doesNotMatch(html, /<nav[\s\S]*data-tab="reports"/);
});
