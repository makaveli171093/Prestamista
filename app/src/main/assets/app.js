'use strict';

const [view, dlg, form, fields, title, error] = ['view', 'dlg', 'form', 'fields', 'title', 'error'].map(k => document.getElementById(k));
let state = JSON.parse(Android.read()), current, currentRental;
state.rentals ||= [];
let currentTab = 'agenda', lastMainTab = 'agenda', currentClientFilter = 'all', currentRentalFilter = 'active';
let toastTimer = null;

const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bs = n => 'Bs ' + (n / 100).toFixed(2);
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/La_Paz' }).format(new Date());
const id = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);

function save() {
  state.rentals ||= [];
  if (!Android.save(JSON.stringify(state))) {
    state = JSON.parse(Android.read());
    state.rentals ||= [];
    throw Error('No se pudo guardar el movimiento.');
  }
  if (typeof Android.checkReminders === 'function') Android.checkReminders();
}

function event(l, kind, details) {
  l.history.push({ id: id(), time: new Date().toISOString(), kind, ...details });
}

const monthsEs = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const boliviaDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/La_Paz' });
const boliviaTime = new Intl.DateTimeFormat('es-BO', { timeZone: 'America/La_Paz', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function readableDates(text) {
  return String(text ?? '').replace(/\b(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?=\b|T)/g,
    (_, year, month, day) => Number(day) + ' de ' + monthsEs[Number(month) - 1] + ' ' + year);
}

function movementDate(value, withTime = false) {
  const instant = new Date(value);
  return readableDates(boliviaDay.format(instant)) + (withTime ? ' · ' + boliviaTime.format(instant) : '');
}

function diffDays(fromIso, toIso) {
  if (typeof daysBetween === 'function') return daysBetween(fromIso, toIso);
  const a = new Date(fromIso + 'T12:00:00Z'), b = new Date(toIso + 'T12:00:00Z');
  return isNaN(a) || isNaN(b) ? 0 : Math.round((b - a) / 86400000);
}

function summaryStats(loans, day) {
  if (typeof portfolioSummary === 'function') return portfolioSummary(loans, day);
  let total = 0, capital = 0, interest = 0, overdue = 0, overdueCount = 0, dueToday = 0, dueTodayCount = 0;
  for (const loan of loans) for (const row of loan.rows) {
    const amount = row.capital + row.interest;
    if (amount <= 0) continue;
    total += amount; capital += row.capital; interest += row.interest;
    if (row.date < day) { overdue += amount; overdueCount++; }
    else if (row.date === day) { dueToday += amount; dueTodayCount++; }
  }
  return { total, capital, interest, overdue, overdueCount, dueToday, dueTodayCount };
}

function rentalStatsSummary(rentalsList, day) {
  if (typeof rentalSummary === 'function') return rentalSummary(rentalsList, day);
  let total = 0, overdue = 0, overdueCount = 0, dueToday = 0, dueTodayCount = 0, activeCount = 0;
  for (const r of rentalsList || []) {
    if (r.active === false) continue;
    activeCount++;
    const amount = Number(r.pendingAmount || 0);
    if (!(amount > 0) || !r.nextDueDate) continue;
    total += amount;
    if (r.nextDueDate < day) { overdue += amount; overdueCount++; }
    else if (r.nextDueDate === day) { dueToday += amount; dueTodayCount++; }
  }
  return { total, overdue, overdueCount, dueToday, dueTodayCount, activeCount };
}

function nextMonthDate(billingDay, fromIso) {
  if (typeof nextMonthlyDate === 'function') return nextMonthlyDate(billingDay, fromIso);
  const d = new Date(fromIso + 'T12:00:00Z');
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(billingDay, last));
  return d.toISOString().slice(0, 10);
}

function dueRemindersList(data, day) {
  if (typeof collectDueReminders === 'function') return collectDueReminders(data, day);
  const end = new Date(day + 'T12:00:00Z');
  end.setUTCDate(end.getUTCDate() + 1);
  const tomorrowStr = end.toISOString().slice(0, 10);
  const names = new Map((data.clients || []).map(c => [c.id, c.name]));
  const phones = new Map((data.clients || []).map(c => [c.id, c.phone || '']));
  const alerts = [];
  for (const l of data.loans || []) {
    const name = names.get(l.client) || 'Cliente';
    const phone = phones.get(l.client) || '';
    (l.rows || []).forEach((row, idx) => {
      const amount = row.capital + row.interest;
      if (amount <= 0 || (row.date !== day && row.date !== tomorrowStr)) return;
      const timing = row.date === day ? 'today' : 'tomorrow';
      alerts.push({
        key: 'loan|' + l.id + '|' + idx + '|' + row.date + '|' + timing,
        kind: 'loan', id: l.id, rowIndex: idx, timing, personName: name, phone,
        unit: 'Cuota ' + (idx + 1) + ' de ' + l.rows.length + (l.concept ? ' · ' + l.concept : ''),
        amount, dueDate: row.date,
        message: timing === 'today' ? name + ' debe pagar ' + bs(amount) + ' hoy.' : 'Mañana toca cobrar ' + bs(amount) + ' a ' + name + '.',
        whatsappText: 'Hola ' + name + ', te recuerdo que ' + (timing === 'today' ? 'hoy' : 'mañana') + ' corresponde el pago de ' + bs(amount) + '.'
      });
    });
  }
  for (const r of data.rentals || []) {
    if (r.active === false) continue;
    const amount = Number(r.pendingAmount || 0);
    if (!(amount > 0) || (r.nextDueDate !== day && r.nextDueDate !== tomorrowStr)) continue;
    const timing = r.nextDueDate === day ? 'today' : 'tomorrow';
    const name = r.tenant?.name || 'Inquilino';
    alerts.push({
      key: 'rental|' + r.id + '|' + r.nextDueDate + '|' + timing,
      kind: 'rental', id: r.id, timing, personName: name, phone: r.tenant?.phone || '',
      unit: r.tenant?.unit || 'Alquiler mensual',
      amount, dueDate: r.nextDueDate,
      message: timing === 'today' ? name + ' debe pagar ' + bs(amount) + ' hoy por alquiler.' : 'Mañana toca cobrar ' + bs(amount) + ' de alquiler a ' + name + '.',
      whatsappText: 'Hola ' + name + ', te recuerdo que ' + (timing === 'today' ? 'hoy' : 'mañana') + ' vence tu alquiler de ' + bs(amount) + '.'
    });
  }
  return alerts.sort((a, b) => (a.timing === b.timing ? a.personName.localeCompare(b.personName, 'es') : a.timing === 'today' ? -1 : 1));
}

function field(key, label, type = 'text', value = '', options, attrs = '') {
  if (type === 'date') {
    return '<label>' + esc(label) + '<span class="calendarField"><input type="date" name="' + key + '" value="' + esc(value) + '" ' + attrs + ' oninput="this.nextElementSibling.textContent=readableDates(this.value)||&quot;Elegir fecha&quot;"><span aria-hidden="true">' + (readableDates(value) || 'Elegir fecha') + '</span></span></label>';
  }
  const decimalKeys = ['p', 'rate', 'received', 'interestPart', 'a', 'interest'];
  const isDecimal = decimalKeys.includes(key) || key.startsWith('capital_') || key.startsWith('interest_');
  return '<label>' + esc(label) + (options
    ? '<select name="' + key + '" ' + attrs + '>' + options.map(o => '<option' + (o === value ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select>'
    : '<input ' + (isDecimal ? 'inputmode="decimal" ' : '') + 'name="' + key + '" type="' + type + '" value="' + esc(value) + '" ' + attrs + '>') + '</label>';
}

function heroAmountField(key, label, value = '') {
  return '<div class="amountInputCard"><label for="hero_' + key + '">' + esc(label) + '</label>' +
    '<div class="amountInputRow"><span class="currencyTag" aria-hidden="true">Bs</span>' +
    '<input id="hero_' + key + '" class="heroAmountInput" name="' + key + '" type="text" inputmode="decimal" autocomplete="off" value="' + esc(value) + '" placeholder="0.00"></div></div>';
}

function scaleHeroInput(input) {
  if (!input?.style) return;
  const len = String(input.value || '').length;
  input.style.fontSize = len > 10 ? '1.35rem' : len > 7 ? '1.65rem' : '2.05rem';
}

function closeDialog() {
  if (!dlg) return;
  if (typeof dlg.close === 'function') dlg.close();
}

// Light-dismiss fallback for browsers without <dialog closedby="any">
if (dlg && typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype) && typeof dlg.addEventListener === 'function') {
  let pressedOutside = false;
  dlg.addEventListener('pointerdown', e => {
    const r = dlg.getBoundingClientRect();
    pressedOutside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  });
  dlg.addEventListener('pointerup', e => {
    const r = dlg.getBoundingClientRect();
    const isOutside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (pressedOutside && isOutside) closeDialog();
  });
}

function showToast(message, actionLabel = '', actionFn = '') {
  const el = document.getElementById('toast');
  if (!el || !('hidden' in el)) return;
  if (typeof clearTimeout === 'function') clearTimeout(toastTimer);
  el.innerHTML = '<span class="toastCheck" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg></span>' +
    '<span class="toastMsg">' + esc(message) + '</span>' +
    (actionLabel ? '<button type="button" class="toastAction" onclick="' + actionFn + ';hideToast()">' + esc(actionLabel) + '</button>' : '');
  el.hidden = false;
  if (typeof setTimeout === 'function') toastTimer = setTimeout(hideToast, actionLabel ? 6500 : 3400);
}

function applyStagger(container) {
  if (!container?.children || (typeof CSS !== 'undefined' && CSS.supports?.('animation-delay: calc(sibling-index() * 0.1s)'))) return;
  const items = Array.from(container.children);
  items.forEach((el, idx) => el.style?.setProperty?.('--sibling-index', String(idx + 1)));
}

function syncProgressRing(root = view) {
  if (!root?.querySelectorAll || (typeof CSS !== 'undefined' && CSS.supports?.('width: attr(value type(<number>))'))) return;
  for (const prog of root.querySelectorAll('progress.progressRing')) {
    prog.style?.setProperty?.('--value', prog.getAttribute('value') || '0');
  }
}

function clientInitials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return [words[0], ...(words.length > 1 ? [words[words.length - 1]] : [])]
    .map(w => Array.from(w)[0]).join('').toLocaleUpperCase('es');
}

function hideToast() {
  const el = document.getElementById('toast');
  if (el) el.hidden = true;
}

function edit(label, html, submit, submitLabel = 'Continuar') {
  closeOptionsMenu();
  form.oninput = null;
  form.onchange = null;
  title.textContent = label;
  fields.innerHTML = html;
  error.textContent = '';
  const submitBtn = document.getElementById('submitBtn');
  if (submitBtn) submitBtn.textContent = submitLabel;
  dlg.showModal();
  const heroInput = fields.querySelector?.('.heroAmountInput');
  if (heroInput) scaleHeroInput(heroInput);
  form.onsubmit = e => {
    e.preventDefault();
    try {
      submit(Object.fromEntries(new FormData(form)));
      closeDialog();
    } catch (ex) {
      error.textContent = ex.message;
    }
  };
}

function button(label, fn, cls = '') {
  return '<button type="button"' + (cls ? ' class="' + cls + '"' : '') + ' onclick="' + fn + '">' + esc(label) + '</button>';
}

function amountText(cents) { return '<strong class="amount">' + bs(cents) + '</strong>'; }
function dateText(text) { return '<em class="dateText">' + esc(readableDates(text)) + '</em>'; }

function loanCaption(loan) {
  const delivery = loan.history.find(e => e.kind === 'Entrega');
  const concept = loan.concept ? esc(loan.concept) + ' · ' : '';
  if (delivery?.amount == null || !delivery.terms?.start) return concept + esc(readableDates(loan.label));
  return concept + 'Préstamo de ' + amountText(delivery.amount) + ' · ' + dateText(delivery.terms.start);
}

function openLoan(l) {
  return '<button type="button" class="loanLink" data-loan="' + esc(l.id) + '" onclick="detail(this.dataset.loan)">' + loanCaption(l) + '</button>';
}

function loanStats(l, day) {
  let pending = 0, capitalPending = 0, interestPending = 0, overdue = 0;
  let totalRows = 0, pendingRows = 0;
  for (const r of l.rows) {
    totalRows++;
    const amt = r.capital + r.interest;
    if (amt > 0) {
      pending += amt;
      capitalPending += r.capital;
      interestPending += r.interest;
      pendingRows++;
      if (r.date < day) overdue += amt;
    }
  }
  const delivery = l.history.find(e => e.kind === 'Entrega');
  const principal = delivery?.amount || 0;
  const paidCapital = principal > 0 ? Math.max(0, principal - capitalPending) : 0;
  const pct = principal > 0 ? Math.min(100, Math.round((paidCapital * 100) / principal)) : (pending === 0 ? 100 : 0);
  const status = pending === 0 ? 'Saldado' : overdue > 0 ? 'En mora' : 'Al día';
  return { pending, capitalPending, interestPending, overdue, totalRows, pendingRows, principal, paidCapital, pct, status };
}

function closeOptionsMenu() {
  const menu = document.getElementById('optionsMenu');
  if (menu && 'open' in menu) menu.open = false;
}

function systemPrefersDark() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)')?.matches;
}

function effectiveTheme() {
  if (state.theme === 'dark' || state.theme === 'light') return state.theme;
  return systemPrefersDark() ? 'dark' : 'light';
}

function applyTheme() {
  const root = document.documentElement;
  const meta = document.querySelector?.('meta[name="color-scheme"]');
  const stored = state.theme === 'dark' || state.theme === 'light' ? state.theme : null;
  if (root?.dataset) {
    if (stored) root.dataset.theme = stored;
    else delete root.dataset.theme;
  }
  if (meta) meta.content = stored || 'light dark';
  const btn = document.getElementById('themeToggleBtn');
  if (btn) {
    const darkNow = effectiveTheme() === 'dark';
    btn.textContent = darkNow ? 'Modo claro' : 'Modo oscuro';
    btn.setAttribute?.('aria-label', darkNow ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
  }
}

function toggleTheme() {
  const target = effectiveTheme() === 'dark' ? 'light' : 'dark';
  const matchesSystem = (target === 'dark') === systemPrefersDark();
  if (matchesSystem) delete state.theme;
  else state.theme = target;
  save();
  applyTheme();
  if (typeof Android.setTheme === 'function') Android.setTheme(state.theme || 'auto');
  closeOptionsMenu();
  showToast(target === 'dark' ? 'Modo oscuro activado.' : 'Modo claro activado.');
}

if (typeof document.addEventListener === 'function') {
  document.addEventListener('pointerdown', e => {
    const menu = document.getElementById('optionsMenu');
    if (menu?.open && !menu.contains(e.target)) menu.open = false;
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeOptionsMenu();
  });
}

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener?.('change', applyTheme);
}

applyTheme();

function tab(name) {
  closeOptionsMenu();
  currentTab = name;
  const isMain = ['agenda', 'clients', 'rentals'].includes(name);
  if (isMain) lastMainTab = name;
  const backBtn = document.getElementById('backBtn');
  if (backBtn) backBtn.hidden = isMain;
  for (const item of document.querySelectorAll?.('[data-tab]') || []) {
    if (item.dataset.tab === name) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
}

function handleBack() {
  const menu = document.getElementById('optionsMenu');
  if (menu?.open) {
    closeOptionsMenu();
    return true;
  }
  if (dlg && dlg.open) {
    closeDialog();
    return true;
  }
  if (!['agenda', 'clients', 'rentals'].includes(currentTab)) {
    if (lastMainTab === 'clients') clients();
    else if (lastMainTab === 'rentals') rentals();
    else agenda();
    return true;
  }
  if (currentTab === 'clients') {
    const panel = document.getElementById('clientSearch');
    const toggle = document.getElementById('toggleFind');
    if (panel && !panel.hidden && toggle) {
      if (typeof toggle.click === 'function') toggle.click();
      else toggle.onclick?.();
      return true;
    }
  }
  if (currentTab === 'rentals') {
    const panel = document.getElementById('rentalSearch');
    const toggle = document.getElementById('toggleRentalFind');
    if (panel && !panel.hidden && toggle) {
      if (typeof toggle.click === 'function') toggle.click();
      else toggle.onclick?.();
      return true;
    }
  }
  if (currentTab !== 'agenda') {
    agenda();
    return true;
  }
  return false;
}

function emptyState(titleText, subtitleText, ctaHtml = '') {
  return '<article class="emptyState"><div class="emptyIcon" aria-hidden="true">' +
    '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.3 2.3L15.8 9.8"/></svg>' +
    '</div><strong>' + esc(titleText) + '</strong><p>' + esc(subtitleText) + '</p>' + ctaHtml + '</article>';
}

function devCreditHtml() {
  return '<footer class="devCredit" aria-label="Desarrollado por HelpTech_LP">' +
    '<span>Desarrollado por:</span>' +
    '<img src="helptech_lp.png" alt="HelpTech_LP" class="devLogo devLogoLight">' +
    '<img src="helptech_lp_dark.png" alt="HelpTech_LP" class="devLogo devLogoDark">' +
    '</footer>';
}

function agenda(week = false) {
  tab('agenda');
  const day = today();
  const end = new Date(day + 'T12:00:00Z');
  end.setUTCDate(end.getUTCDate() + 7);
  const limit = end.toISOString().slice(0, 10);
  const groups = { late: [], today: [], week: [] };
  const names = new Map(state.clients.map(c => [c.id, c.name]));
  const stats = summaryStats(state.loans, day);
  const rentalsList = state.rentals || [];
  const rentStats = rentalStatsSummary(rentalsList, day);
  let expected = 0;

  for (const loan of state.loans) {
    const activeTotal = loan.rows.filter(r => r.capital + r.interest > 0).length;
    let activeOrdinal = 0;
    loan.rows.forEach((row, idx) => {
      const amount = row.capital + row.interest;
      if (amount <= 0) return;
      activeOrdinal++;
      if (row.date > limit) return;
      const group = row.date < day ? 'late' : row.date === day ? 'today' : 'week';
      if (group === 'week') expected += amount;
      groups[group].push({ kind: 'loan', date: row.date, amount, loan, rowIndex: idx, ordinal: idx + 1, totalRows: loan.rows.length, activeOrdinal, activeTotal });
    });
  }

  for (const r of rentalsList) {
    if (r.active === false) continue;
    const amount = Number(r.pendingAmount || 0);
    if (!(amount > 0) || !r.nextDueDate || r.nextDueDate > limit) continue;
    const group = r.nextDueDate < day ? 'late' : r.nextDueDate === day ? 'today' : 'week';
    if (group === 'week') expected += amount;
    groups[group].push({ kind: 'rental', date: r.nextDueDate, amount, rental: r });
  }

  const totalCombined = stats.total + rentStats.total;
  const overdueCombined = stats.overdue + rentStats.overdue;
  const healthyRatio = totalCombined > 0
    ? Math.max(0, Math.round(((totalCombined - overdueCombined) * 100) / totalCombined))
    : 100;

  function list(sectionTitle, items, kind) {
    const cards = items.sort((a, b) => a.date.localeCompare(b.date)).map(item => {
      const lateDays = kind === 'late' ? diffDays(item.date, day) : 0;
      const dueBadge = kind === 'late'
        ? '<span class="badge danger">Vencido · ' + lateDays + (lateDays === 1 ? ' día' : ' días') + '</span>'
        : kind === 'today'
          ? '<span class="badge warn">Para hoy</span>'
          : '<span class="badge">' + esc(readableDates(item.date)) + '</span>';

      if (item.kind === 'rental') {
        const r = item.rental;
        return '<article class="agendaCard ' + (kind === 'late' ? 'isLate' : '') + '">' +
          '<div class="cardTop"><div><strong>' + esc(r.tenant?.name || 'Inquilino') + '</strong>' +
          '<div class="metaRow">' + dueBadge + '<span class="badge rentalTag">Alquiler</span>' +
          (r.tenant?.unit ? '<span class="metaMuted">' + esc(r.tenant.unit) + '</span>' : '') + '</div></div>' +
          '<div class="cardAmount">' + amountText(item.amount) + '</div></div>' +
          '<p class="cardSub">' + (kind !== 'week' ? dateText(item.date) + ' · ' : '') + 'Mensualidad ' + amountText(r.monthlyAmount) + ' · Día ' + esc(r.billingDay) + '</p>' +
          '<div class="cardActions">' +
          button('Cobrar', "quickPayRental('" + r.id + "')", 'primary') +
          button('Ver alquiler', "rentalDetail('" + r.id + "')") +
          '</div></article>';
      }

      const { loan, date, amount, rowIndex, ordinal, totalRows } = item;
      return '<article class="agendaCard ' + (kind === 'late' ? 'isLate' : '') + '">' +
        '<div class="cardTop"><div><strong>' + esc(names.get(loan.client)) + '</strong>' +
        '<div class="metaRow">' + dueBadge + '<span class="badge info">Préstamo</span><span class="metaMuted">Cuota ' + ordinal + ' de ' + totalRows + '</span></div></div>' +
        '<div class="cardAmount">' + amountText(amount) + '</div></div>' +
        '<p class="cardSub">' + (kind !== 'week' ? dateText(date) + ' · ' : '') + loanCaption(loan) + '</p>' +
        '<div class="cardActions">' +
        button('Cobrar', "quickPay('" + loan.id + "'," + rowIndex + ")", 'primary') +
        button('Ver préstamo', "detail('" + loan.id + "')") +
        '</div></article>';
    });
    const emptyMsg = kind === 'late' ? 'Sin cobros vencidos.' : kind === 'today' ? 'Sin cobros programados para hoy.' : 'Sin cobros.';
    return '<h3>' + sectionTitle + '</h3>' + (cards.length ? '<div class="staggerList">' + cards.join('') + '</div>' : '<p class="empty">' + emptyMsg + '</p>');
  }

  const alerts = !week ? dueRemindersList(state, day) : [];
  const remindersHtml = alerts.length
    ? '<section class="reminderBanner" aria-label="Recordatorios de cobro">' +
      '<div class="reminderHead"><strong>Recordatorios (hoy y mañana)</strong><span class="badge warn">' + alerts.length + '</span></div>' +
      alerts.map(a => {
        const wa = whatsappHref(a.phone, a.whatsappText);
        const payFn = a.kind === 'rental' ? "quickPayRental('" + a.id + "')" : "quickPay('" + a.id + "'," + a.rowIndex + ")";
        return '<div class="reminderItem">' +
          '<div><span class="badge ' + (a.timing === 'today' ? 'warn' : 'info') + '">' + (a.timing === 'today' ? 'Hoy' : 'Mañana') + '</span> ' +
          '<span class="badge ' + (a.kind === 'rental' ? 'rentalTag' : '') + '">' + (a.kind === 'rental' ? 'Alquiler' : 'Préstamo') + '</span>' +
          '<p>' + esc(a.message) + '</p></div>' +
          '<div class="cardActions">' +
          button('Cobrar', payFn, 'primary') +
          (wa ? '<a class="chipLink" href="' + esc(wa) + '">Enviar WhatsApp</a>' : '') +
          '</div></div>';
      }).join('') + '</section>'
    : '';

  const onboardingCta = !state.clients.length && !rentalsList.length
    ? emptyState('Empieza tu registro', 'Agrega clientes para préstamos o registra inquilinos en alquileres sin internet.',
      '<div class="toolbarRow">' + button('Agregar cliente', 'newClient()', 'primary') + button('Registrar alquiler', 'newRental()') + '</div>')
    : '';

  const noDueToday = (state.clients.length > 0 || rentalsList.length > 0) && !week && !groups.late.length && !groups.today.length
    ? emptyState('Todo al día', 'No tienes cobros vencidos ni programados para hoy.')
    : '';

  const gridItems = rentalsList.length > 0 || rentStats.total > 0
    ? '<div><span>Préstamos</span><b>' + bs(stats.total) + '</b></div>' +
      '<div><span>Alquileres</span><b>' + bs(rentStats.total) + '</b></div>' +
      '<div class="' + (overdueCombined > 0 ? 'heroAlert' : '') + '"><span>Vencido</span><b>' + bs(overdueCombined) + '</b></div>'
    : '<div><span>Capital</span><b>' + bs(stats.capital) + '</b></div>' +
      '<div><span>Interés</span><b>' + bs(stats.interest) + '</b></div>' +
      '<div class="' + (overdueCombined > 0 ? 'heroAlert' : '') + '"><span>Vencido</span><b>' + bs(overdueCombined) + '</b></div>';

  view.innerHTML = '<h2>Agenda</h2>' +
    '<section class="hero">' +
    '<div class="heroMain"><div><small>Total por cobrar</small><strong>' + bs(totalCombined) + '</strong></div>' +
    '<div class="progressRingWrap"><progress class="progressRing onHero" value="' + healthyRatio + '" max="100" aria-label="Cartera al día: ' + healthyRatio + '%" style="--value:' + healthyRatio + '"></progress>' +
    '<div class="progressRingCenter" aria-hidden="true"><span>' + healthyRatio + '%</span><small>al día</small></div></div></div>' +
    '<div class="heroGrid">' + gridItems + '</div></section>' +
    onboardingCta +
    remindersHtml +
    '<div class="segmented" role="group" aria-label="Período de agenda">' +
    '<button type="button" aria-pressed="' + !week + '" onclick="agenda()">Hoy y vencidos' + (groups.late.length + groups.today.length ? ' (' + (groups.late.length + groups.today.length) + ')' : '') + '</button>' +
    '<button type="button" aria-pressed="' + week + '" onclick="agenda(true)">Próximos 7 días' + (groups.week.length ? ' (' + groups.week.length + ')' : '') + '</button>' +
    '</div>' +
    (week
      ? '<p>Desde mañana hasta ' + dateText(limit) + '</p>' + list('Por cobrar · ' + bs(expected), groups.week, 'week')
      : noDueToday || (list('Vencidos', groups.late, 'late') + list('Para hoy', groups.today, 'today'))) +
    devCreditHtml();

  for (const listEl of view.querySelectorAll?.('.staggerList') || []) applyStagger(listEl);
  syncProgressRing(view);
}

function quickPay(loanId, rowIndex) {
  current = loanId;
  pay(rowIndex, true);
}

function quickPayRental(rentalId) {
  payRental(rentalId, true);
}

function client(l) { return state.clients.find(c => c.id === l.client); }

function clientMatches(c, query) {
  const normalize = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const text = normalize(query);
  if (!text || normalize(c.name).includes(text)) return true;
  const compact = v => normalize(v).replace(/[\s.+()-]/g, '');
  const key = compact(text);
  return !!key && [c.phone, c.ci].some(v => compact(v).includes(key));
}

function whatsappHref(phone, text = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  const full = digits.length === 8 ? '591' + digits : digits;
  return 'https://wa.me/' + full + (text ? '?text=' + encodeURIComponent(text) : '');
}

function contactActions(c, waText = '') {
  if (!c?.phone) return '';
  const tel = String(c.phone).replace(/[^\d+]/g, '');
  const wa = whatsappHref(c.phone, waText);
  return '<div class="contactLinks">' +
    (tel ? '<a class="chipLink" href="tel:' + esc(tel) + '">Llamar</a>' : '') +
    (wa ? '<a class="chipLink" href="' + esc(wa) + '">WhatsApp</a>' : '') +
    '</div>';
}

function clients(filterMode = currentClientFilter) {
  tab('clients');
  currentClientFilter = filterMode;
  const day = today();
  view.innerHTML = '<div class="clientsHeading"><h2>Préstamos</h2>' +
    '<button type="button" class="searchIcon" id="toggleFind" aria-label="Buscar cliente" aria-expanded="false" aria-controls="clientSearch"><span aria-hidden="true"></span></button></div>' +
    '<div class="toolbarRow">' + button('Agregar cliente', 'newClient()', 'primary') + '</div>' +
    '<div class="segmented" role="group" aria-label="Filtrar clientes">' +
    '<button type="button" aria-pressed="' + (filterMode === 'all') + '" onclick="clients(\'all\')">Todos</button>' +
    '<button type="button" aria-pressed="' + (filterMode === 'active') + '" onclick="clients(\'active\')">Con deuda</button>' +
    '<button type="button" aria-pressed="' + (filterMode === 'settled') + '" onclick="clients(\'settled\')">Saldados</button>' +
    '</div>' +
    '<label id="clientSearch" hidden>Buscar cliente<input type="search" placeholder="Nombre, celular o carnet" id="findClient"></label>' +
    '<section id="clientResults"></section>';

  const input = document.getElementById('findClient'), results = document.getElementById('clientResults');
  const byOwner = new Map();
  for (const l of state.loans) {
    if (!byOwner.has(l.client)) byOwner.set(l.client, []);
    byOwner.get(l.client).push(l);
  }

  function clientRank(c) {
    const loans = byOwner.get(c.id) || [];
    const st = loans.map(l => loanStats(l, day));
    if (st.some(s => s.overdue > 0)) return 0;
    if (st.some(s => s.pending > 0)) return 1;
    return 2;
  }

  function show() {
    const query = input.value;
    const list = state.clients
      .filter(c => clientMatches(c, query))
      .filter(c => {
        const loans = byOwner.get(c.id) || [];
        const hasPending = loans.some(l => loanStats(l, day).pending > 0);
        if (filterMode === 'active') return hasPending;
        if (filterMode === 'settled') return loans.length > 0 && !hasPending;
        return true;
      })
      .sort((a, b) => clientRank(a) - clientRank(b) || a.name.localeCompare(b.name, 'es'));

    results.innerHTML = list.map(c => {
      const loans = byOwner.get(c.id) || [];
      const activeLoans = [], settledLoans = [];
      for (const l of loans) {
        const st = loanStats(l, day);
        const badgeCls = st.status === 'En mora' ? 'danger' : st.status === 'Saldado' ? 'ok' : 'info';
        const rowHtml = '<button type="button" class="loanLink loanCardRow" data-loan="' + esc(l.id) + '" onclick="detail(this.dataset.loan)">' +
          '<span>' + loanCaption(l) + '</span>' +
          '<span class="loanRowMeta"><span class="badge ' + badgeCls + '">' + esc(st.status) + '</span>' +
          (st.pending > 0 ? amountText(st.pending) : '') + '</span></button>';
        if (st.pending > 0) activeLoans.push(rowHtml);
        else settledLoans.push(rowHtml);
      }
      const settledSection = settledLoans.length
        ? (activeLoans.length
          ? '<details class="settledGroup"><summary>Préstamos saldados (' + settledLoans.length + ')</summary>' + settledLoans.join('') + '</details>'
          : settledLoans.join(''))
        : '';
      const hasLate = loans.some(l => loanStats(l, day).overdue > 0);
      const hasDebt = activeLoans.length > 0;
      const avatarTone = hasLate ? 'danger' : hasDebt ? 'info' : 'ok';
      return '<article class="clientCard">' +
        '<div class="clientHeader"><div class="clientIdentity">' +
        '<span class="clientAvatar ' + avatarTone + '" aria-hidden="true">' + esc(clientInitials(c.name)) + '</span>' +
        '<div><strong>' + esc(c.name) + '</strong>' +
        (c.phone || c.ci ? '<p class="metaMuted">' + esc([c.phone, c.ci].filter(Boolean).join(' · ')) + '</p>' : '') +
        '</div></div>' + button('Editar', "editClient('" + c.id + "')", 'ghostBtn') + '</div>' +
        contactActions(c) +
        activeLoans.join('') + settledSection +
        '<div class="cardActions">' + button('Nuevo préstamo', "newLoan('" + c.id + "')") + '</div>' +
        '</article>';
    }).join('') || '<p>Sin clientes que mostrar.</p>';
    results.className = 'staggerList';
    applyStagger(results);
  }

  const toggle = document.getElementById('toggleFind'), panel = document.getElementById('clientSearch');
  panel.hidden = true;
  toggle.onclick = () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    toggle.setAttribute('aria-label', panel.hidden ? 'Buscar cliente' : 'Cerrar búsqueda');
    if (panel.hidden) { input.value = ''; show(); toggle.focus(); }
    else input.focus();
  };
  input.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); toggle.click(); } };
  input.oninput = show;
  show();
}

function missingReceipts() {
  tab('missing');
  const names = new Map(state.clients.map(c => [c.id, c.name]));
  const records = [];
  for (const loan of state.loans) {
    const cancelled = new Set(loan.history.filter(e => e.kind === 'Anulación').map(e => e.movement));
    loan.history.forEach(e => {
      if (!e.photo && !cancelled.has(e.id) && ['Entrega', 'Cobro', 'Liquidación'].includes(e.kind)) {
        records.push({ id: loan.id, person: names.get(loan.client), caption: loanCaption(loan), e, openFn: "detail('" + loan.id + "')", openLabel: 'Ver préstamo' });
      }
    });
  }
  for (const r of state.rentals || []) {
    const cancelled = new Set((r.history || []).filter(e => e.kind === 'Anulación').map(e => e.movement));
    (r.history || []).forEach(e => {
      if (!e.photo && !cancelled.has(e.id) && ['Cobro alquiler', 'Abono parcial'].includes(e.kind)) {
        records.push({ id: r.id, person: r.tenant?.name || 'Inquilino', caption: 'Alquiler · ' + (r.tenant?.unit || 'Mensual'), e, openFn: "rentalDetail('" + r.id + "')", openLabel: 'Ver alquiler' });
      }
    });
  }
  records.sort((a, b) => b.e.time.localeCompare(a.e.time));
  view.innerHTML = '<h2>Sin comprobante</h2><section id="missingList">' + (records.map(({ id: itemId, person, caption, e, openFn, openLabel }) =>
    '<article><strong>' + esc(person) + '</strong><p>' + esc(e.kind) + ' · ' + amountText(e.amount) + '</p>' +
    '<small>' + caption + ' · ' + dateText(movementDate(e.time)) + '</small>' +
    '<div class="cardActions">' + button('Adjuntar comprobante', "Android.attach('" + itemId + "','" + e.id + "')", 'primary') +
    button(openLabel, openFn) + '</div></article>'
  ).join('') || emptyState('Comprobantes al día', 'Todos los movimientos vigentes tienen comprobante.')) + '</section>';
}

function rentalMatches(r, query) {
  const normalize = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const text = normalize(query);
  if (!text) return true;
  const t = r.tenant || {};
  if ([t.name, t.unit, t.notes].some(v => normalize(v).includes(text))) return true;
  const compact = v => normalize(v).replace(/[\s.+()-]/g, '');
  const key = compact(text);
  return !!key && [t.phone, t.ci].some(v => compact(v).includes(key));
}

function rentalStats(r, day) {
  const isActive = r.active !== false;
  const pending = isActive ? Number(r.pendingAmount || 0) : 0;
  const overdue = isActive && pending > 0 && r.nextDueDate && r.nextDueDate < day;
  const dueToday = isActive && pending > 0 && r.nextDueDate === day;
  const status = !isActive ? 'Finalizado' : overdue ? 'En mora' : dueToday ? 'Para hoy' : 'Al día';
  const badgeCls = !isActive ? '' : overdue ? 'danger' : dueToday ? 'warn' : 'ok';
  return { isActive, pending, overdue, dueToday, status, badgeCls };
}

function rentals(filterMode = currentRentalFilter) {
  tab('rentals');
  currentRentalFilter = filterMode;
  const day = today();
  const listAll = state.rentals || [];
  view.innerHTML = '<div class="clientsHeading"><h2>Alquileres</h2>' +
    '<button type="button" class="searchIcon" id="toggleRentalFind" aria-label="Buscar inquilino" aria-expanded="false" aria-controls="rentalSearch"><span aria-hidden="true"></span></button></div>' +
    '<div class="toolbarRow">' + button('Registrar alquiler', 'newRental()', 'primary') + '</div>' +
    '<div class="segmented" role="group" aria-label="Filtrar alquileres">' +
    '<button type="button" aria-pressed="' + (filterMode === 'active') + '" onclick="rentals(\'active\')">Activos</button>' +
    '<button type="button" aria-pressed="' + (filterMode === 'inactive') + '" onclick="rentals(\'inactive\')">Finalizados</button>' +
    '<button type="button" aria-pressed="' + (filterMode === 'all') + '" onclick="rentals(\'all\')">Todos</button>' +
    '</div>' +
    '<label id="rentalSearch" hidden>Buscar inquilino<input type="search" placeholder="Nombre, inmueble, celular o carnet" id="findRental"></label>' +
    '<section id="rentalResults"></section>';

  const input = document.getElementById('findRental'), results = document.getElementById('rentalResults');

  function rank(r) {
    const st = rentalStats(r, day);
    if (!st.isActive) return 3;
    if (st.overdue) return 0;
    if (st.dueToday) return 1;
    return 2;
  }

  function show() {
    const query = input.value;
    const filtered = listAll
      .filter(r => rentalMatches(r, query))
      .filter(r => {
        if (filterMode === 'active') return r.active !== false;
        if (filterMode === 'inactive') return r.active === false;
        return true;
      })
      .sort((a, b) => rank(a) - rank(b) || (a.nextDueDate || '').localeCompare(b.nextDueDate || '') || (a.tenant?.name || '').localeCompare(b.tenant?.name || '', 'es'));

    results.innerHTML = filtered.map(r => {
      const t = r.tenant || {};
      const st = rentalStats(r, day);
      const avatarTone = !st.isActive ? 'ok' : st.overdue ? 'danger' : 'info';
      const subParts = [t.unit, t.phone, t.ci].filter(Boolean);
      return '<article class="clientCard ' + (st.overdue ? 'isLate' : '') + '">' +
        '<div class="clientHeader"><div class="clientIdentity">' +
        '<span class="clientAvatar ' + avatarTone + '" aria-hidden="true">' + esc(clientInitials(t.name)) + '</span>' +
        '<div><strong>' + esc(t.name) + '</strong>' +
        (subParts.length ? '<p class="metaMuted">' + esc(subParts.join(' · ')) + '</p>' : '') +
        '</div></div>' +
        '<span class="badge ' + st.badgeCls + '">' + esc(st.status) + '</span></div>' +
        '<p class="cardSub">Mensualidad ' + amountText(r.monthlyAmount) +
        (st.isActive && r.nextDueDate ? ' · Próximo cobro: ' + dateText(r.nextDueDate) : '') +
        (st.isActive && st.pending !== r.monthlyAmount ? ' · Saldo: ' + amountText(st.pending) : '') + '</p>' +
        contactActions(t) +
        '<div class="cardActions">' +
        (st.isActive ? button('Cobrar', "quickPayRental('" + r.id + "')", 'primary') : '') +
        button('Ver detalle', "rentalDetail('" + r.id + "')") +
        button('Editar', "editRental('" + r.id + "')", 'ghostBtn') +
        '</div></article>';
    }).join('') || emptyState('Sin alquileres', filterMode === 'inactive' ? 'No hay contratos finalizados.' : 'Registra un inquilino con sus datos personales y monto mensual.', button('Registrar alquiler', 'newRental()', 'primary'));
    results.className = 'staggerList';
    applyStagger(results);
  }

  const toggle = document.getElementById('toggleRentalFind'), panel = document.getElementById('rentalSearch');
  panel.hidden = true;
  toggle.onclick = () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    toggle.setAttribute('aria-label', panel.hidden ? 'Buscar inquilino' : 'Cerrar búsqueda');
    if (panel.hidden) { input.value = ''; show(); toggle.focus(); }
    else input.focus();
  };
  input.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); toggle.click(); } };
  input.oninput = show;
  show();
}

function newRental() {
  const defaultDay = Number(today().slice(8, 10)) || 1;
  edit('Nuevo alquiler',
    heroAmountField('monthlyAmount', 'Monto del alquiler mensual (Bs)') +
    field('name', 'Nombre completo del inquilino') +
    field('ci', 'Carnet de identidad', 'text') +
    field('phone', 'Teléfono / WhatsApp', 'tel') +
    field('unit', 'Inmueble, cuarto o departamento', 'text', '', null, 'placeholder="Ej. Depto 2B, Cuarto 4..." maxlength="60"') +
    field('notes', 'Datos adicionales o garantía (opcional)', 'text', '', null, 'maxlength="120"') +
    '<div class="dates">' +
    field('startDate', 'Inicio de contrato', 'date', today()) +
    field('nextDueDate', 'Fecha de primer cobro', 'date', today()) +
    '</div>' +
    field('billingDay', 'Día de cobro mensual (1 al 31)', 'number', String(defaultDay), null, 'min="1" max="31"'),
    v => {
      const monthly = money(v.monthlyAmount);
      if (!(monthly > 0)) throw Error('Ingrese el monto del alquiler mensual.');
      if (!v.name.trim()) throw Error('Ingrese el nombre del inquilino.');
      const billingDay = Number(v.billingDay);
      if (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 31) throw Error('El día de cobro debe estar entre 1 y 31.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.nextDueDate || '')) throw Error('Elija la fecha del primer cobro.');
      const r = {
        id: id(),
        tenant: {
          name: v.name.trim(),
          ci: (v.ci || '').trim(),
          phone: (v.phone || '').trim(),
          unit: (v.unit || '').trim(),
          notes: (v.notes || '').trim()
        },
        monthlyAmount: monthly,
        billingDay,
        startDate: v.startDate || today(),
        nextDueDate: v.nextDueDate,
        pendingAmount: monthly,
        active: true,
        history: []
      };
      event(r, 'Inicio', { amount: monthly, note: r.tenant.unit || 'Alquiler mensual', date: r.nextDueDate });
      state.rentals ||= [];
      state.rentals.push(r);
      save();
      rentalDetail(r.id);
      showToast('Alquiler registrado · ' + bs(monthly));
    }, 'Guardar alquiler');

  if (form.elements?.nextDueDate && form.elements?.billingDay) {
    let customDay = false;
    form.elements.billingDay.oninput = () => { customDay = true; };
    form.elements.nextDueDate.onchange = () => {
      if (!customDay && /^\d{4}-\d{2}-\d{2}$/.test(form.elements.nextDueDate.value)) {
        form.elements.billingDay.value = String(Number(form.elements.nextDueDate.value.slice(8, 10)));
      }
    };
  }
}

function editRental(rentalId) {
  const r = (state.rentals || []).find(x => x.id === rentalId);
  if (!r) return;
  const t = r.tenant || {};
  const canDelete = (r.history || []).every(e => ['Inicio', 'Comprobante adjuntado', 'Comprobante cambiado', 'Comprobante anterior'].includes(e.kind));
  const deleteHtml = canDelete
    ? '<div class="dangerZone">' + button('Eliminar alquiler', "deleteRental('" + r.id + "')", 'dangerBtn') + '</div>'
    : '';
  edit('Editar alquiler',
    heroAmountField('monthlyAmount', 'Alquiler mensual (Bs)', (r.monthlyAmount / 100).toFixed(2)) +
    field('name', 'Nombre completo del inquilino', 'text', t.name || '') +
    field('ci', 'Carnet de identidad', 'text', t.ci || '') +
    field('phone', 'Teléfono / WhatsApp', 'tel', t.phone || '') +
    field('unit', 'Inmueble, cuarto o departamento', 'text', t.unit || '') +
    field('notes', 'Datos adicionales o garantía', 'text', t.notes || '') +
    '<div class="dates">' +
    field('nextDueDate', 'Próximo cobro', 'date', r.nextDueDate || today()) +
    field('billingDay', 'Día mensual (1-31)', 'number', String(r.billingDay || 1), null, 'min="1" max="31"') +
    '</div>' +
    field('pendingAmount', 'Saldo actual del mes (Bs)', 'text', ((r.pendingAmount ?? r.monthlyAmount) / 100).toFixed(2)) +
    deleteHtml,
    v => {
      const monthly = money(v.monthlyAmount);
      const pending = money(v.pendingAmount);
      if (!(monthly > 0)) throw Error('El alquiler mensual debe ser mayor a cero.');
      if (!v.name.trim()) throw Error('Ingrese el nombre del inquilino.');
      const billingDay = Number(v.billingDay);
      if (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 31) throw Error('El día mensual debe estar entre 1 y 31.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.nextDueDate || '')) throw Error('Indique la próxima fecha de cobro.');
      r.tenant = {
        name: v.name.trim(),
        ci: (v.ci || '').trim(),
        phone: (v.phone || '').trim(),
        unit: (v.unit || '').trim(),
        notes: (v.notes || '').trim()
      };
      r.monthlyAmount = monthly;
      r.billingDay = billingDay;
      r.nextDueDate = v.nextDueDate;
      r.pendingAmount = pending;
      event(r, 'Cambio de contrato', { amount: monthly, note: 'Datos actualizados', date: r.nextDueDate });
      save();
      rentalDetail(r.id);
      showToast('Alquiler actualizado.');
    }, 'Guardar cambios');
}

function deleteRental(rentalId) {
  state.rentals = (state.rentals || []).filter(x => x.id !== rentalId);
  save();
  closeDialog();
  rentals();
  showToast('Alquiler eliminado.');
}

function toggleRentalActive(rentalId) {
  const r = (state.rentals || []).find(x => x.id === rentalId);
  if (!r) return;
  r.active = r.active === false;
  event(r, r.active ? 'Reactivación' : 'Pausa', { note: r.active ? 'Contrato reactivado' : 'Alquiler finalizado' });
  save();
  rentalDetail(r.id);
  showToast(r.active ? 'Alquiler reactivado.' : 'Alquiler finalizado.');
}

function buildRentalShareText(r) {
  const t = r.tenant || {};
  return [
    'Resumen de alquiler · ' + (t.name || 'Inquilino'),
    t.unit ? 'Inmueble: ' + t.unit : '',
    'Mensualidad: ' + bs(r.monthlyAmount),
    r.active === false ? 'Estado: Finalizado' : 'Próximo cobro: ' + readableDates(r.nextDueDate) + ' (' + bs(r.pendingAmount) + ')'
  ].filter(Boolean).join('\n');
}

function shareRentalSummary(rentalId) {
  const r = (state.rentals || []).find(x => x.id === rentalId);
  if (!r || typeof Android.shareText !== 'function') return;
  Android.shareText('Resumen de alquiler', buildRentalShareText(r));
}

function canUndoRental(r) {
  const last = latest(r);
  return ['Cobro alquiler', 'Abono parcial'].includes(last?.kind);
}

function undoRental(rentalId) {
  const r = (state.rentals || []).find(x => x.id === rentalId);
  const last = r && latest(r);
  if (!canUndoRental(r)) return;
  edit('Anular cobro de alquiler', field('note', 'Motivo de corrección'), v => {
    if (!v.note.trim()) throw Error('Indique un motivo.');
    const prevDue = r.nextDueDate, prevPending = r.pendingAmount;
    event(r, 'Anulación', { movement: last.id, note: v.note, beforeState: { nextDueDate: prevDue, pendingAmount: prevPending } });
    if (last.beforeState) {
      r.nextDueDate = last.beforeState.nextDueDate;
      r.pendingAmount = last.beforeState.pendingAmount;
    }
    save();
    rentalDetail(r.id);
    showToast('Cobro de alquiler anulado.');
  }, 'Anular cobro');
}

function rentalDetail(rentalId) {
  tab('rentalDetail');
  currentRental = rentalId;
  const r = (state.rentals || []).find(x => x.id === rentalId);
  if (!r) { rentals(); return; }
  const day = today();
  const t = r.tenant || {};
  const st = rentalStats(r, day);
  const alertForThis = dueRemindersList({ clients: [], loans: [], rentals: [r] }, day)[0];
  const personalLine = [t.unit, t.ci ? 'CI: ' + t.ci : '', t.phone].filter(Boolean).join(' · ');

  view.innerHTML =
    '<div class="detailHeader"><div><h2>' + esc(t.name) + '</h2>' +
    (personalLine ? '<p>' + esc(personalLine) + '</p>' : '') +
    (t.notes ? '<p class="metaMuted">' + esc(t.notes) + '</p>' : '') +
    '</div><span class="badge ' + st.badgeCls + '">' + esc(st.status) + '</span></div>' +
    contactActions(t, alertForThis?.whatsappText || '') +
    '<section class="progressCard">' +
    '<div class="progressTop"><span>Alquiler mensual · ' + amountText(r.monthlyAmount) + '</span></div>' +
    '<p class="metaMuted">' + (st.isActive
      ? 'Próximo cobro: ' + dateText(r.nextDueDate) + ' (día ' + esc(r.billingDay) + ') · Saldo actual: ' + amountText(r.pendingAmount)
      : 'Contrato finalizado · No genera nuevos cobros ni notificaciones.') + '</p>' +
    '</section>' +
    '<div class="toolbarRow">' +
    (st.isActive ? button('Cobrar alquiler', "payRental('" + r.id + "')", 'primary') : '') +
    button('Editar datos', "editRental('" + r.id + "')") +
    button(st.isActive ? 'Finalizar alquiler' : 'Reactivar alquiler', "toggleRentalActive('" + r.id + "')") +
    (typeof Android.shareText === 'function' ? button('Compartir resumen', "shareRentalSummary('" + r.id + "')") : '') +
    '</div>' +
    '<div class="toolbarRow">' +
    (canUndoRental(r) ? button('Corregir último cobro', "undoRental('" + r.id + "')") : '') +
    '</div>' +
    '<h3>Historial</h3>' + (r.history || []).slice().reverse().map(e => historyRow(e, r.id)).join('');
}

function payRental(rentalId, returnToAgenda = false) {
  const r = (state.rentals || []).find(x => x.id === rentalId);
  if (!r) return;
  const due = Number(r.pendingAmount || r.monthlyAmount);
  edit('Cobrar alquiler',
    '<p class="metaMuted">' + esc(r.tenant?.name) + (r.tenant?.unit ? ' · ' + esc(r.tenant.unit) : '') + ' · Vence ' + dateText(r.nextDueDate) + '</p>' +
    heroAmountField('received', '¿Cuánto pagó? (Bs)', (due / 100).toFixed(2)) +
    '<div class="quickChips"><button type="button" onclick="if(form.elements.received){form.elements.received.value=\'' + (due / 100).toFixed(2) + '\';form.oninput?.();}">Mes completo (' + bs(due) + ')</button></div>' +
    section('partialRental', field('partialMode', 'Si el pago es menor al saldo', '', 'Dejar saldo pendiente', ['Dejar saldo pendiente', 'Cerrar mes y avanzar al siguiente'])) +
    field('note', 'Nota o referencia (opcional)'),
    v => {
      const received = money(v.received);
      if (!(received > 0)) throw Error('Ingrese un monto mayor a cero.');
      if (received > due) throw Error('El pago supera el saldo actual (' + bs(due) + ').');
      const beforeState = { nextDueDate: r.nextDueDate, pendingAmount: r.pendingAmount };
      const full = received === due || v.partialMode === 'Cerrar mes y avanzar al siguiente';
      const nextDue = full ? nextMonthDate(r.billingDay || 1, r.nextDueDate) : r.nextDueDate;
      const nextPending = full ? r.monthlyAmount : (due - received);
      const kind = received === due ? 'Cobro alquiler' : 'Abono parcial';
      const note = [v.note?.trim(), !full ? 'Queda saldo ' + bs(nextPending) : (received < due ? 'Mes cerrado' : '')].filter(Boolean).join(' · ');
      event(r, kind, { amount: received, beforeState, afterState: { nextDueDate: nextDue, pendingAmount: nextPending }, note });
      r.nextDueDate = nextDue;
      r.pendingAmount = nextPending;
      save();
      const evId = r.history[r.history.length - 1].id;
      if (returnToAgenda) agenda();
      else rentalDetail(r.id);
      showToast('Alquiler cobrado · ' + bs(received), 'Adjuntar foto', "Android.attach('" + r.id + "','" + evId + "')");
    }, 'Registrar cobro');

  if (!form.elements) return;
  function sync() {
    error.textContent = '';
    const hero = fields.querySelector?.('.heroAmountInput');
    if (hero) scaleHeroInput(hero);
    let rec = 0;
    try { rec = money(form.elements.received.value); } catch { rec = 0; }
    showSection('partialRental', rec > 0 && rec < due);
  }
  form.oninput = sync;
  form.onchange = sync;
  sync();
}

function newClient() {
  edit('Nuevo cliente',
    field('name', 'Nombre completo') +
    '<details open><summary>Teléfono o carnet (opcional)</summary>' +
    field('phone', 'Teléfono / WhatsApp', 'tel') +
    field('ci', 'Carnet de identidad') +
    '</details>',
    v => {
      if (!v.name.trim()) throw Error('Ingrese el nombre.');
      state.clients.push({ id: id(), name: v.name.trim(), phone: (v.phone || '').trim(), ci: (v.ci || '').trim() });
      save();
      clients();
      showToast('Cliente registrado.');
    }, 'Guardar cliente');
}

function editClient(clientId) {
  const c = state.clients.find(x => x.id === clientId);
  if (!c) return;
  const hasLoans = state.loans.some(l => l.client === clientId);
  const deleteBtn = !hasLoans
    ? '<div class="dangerZone">' + button('Eliminar cliente', "deleteClient('" + c.id + "')", 'dangerBtn') + '</div>'
    : '<p class="hintText">Este cliente tiene préstamos registrados y no puede eliminarse.</p>';
  edit('Editar cliente',
    field('name', 'Nombre completo', 'text', c.name) +
    field('phone', 'Teléfono / WhatsApp', 'tel', c.phone || '') +
    field('ci', 'Carnet de identidad', 'text', c.ci || '') +
    deleteBtn,
    v => {
      if (!v.name.trim()) throw Error('Ingrese el nombre.');
      c.name = v.name.trim();
      c.phone = (v.phone || '').trim();
      c.ci = (v.ci || '').trim();
      save();
      clients();
      showToast('Datos del cliente actualizados.');
    }, 'Guardar cambios');
}

function deleteClient(clientId) {
  if (state.loans.some(l => l.client === clientId)) return;
  state.clients = state.clients.filter(c => c.id !== clientId);
  save();
  closeDialog();
  clients();
  showToast('Cliente eliminado.');
}

function section(key, body) { return '<div data-section="' + key + '">' + body + '</div>'; }

function showSection(key, show) {
  const group = fields.querySelector?.('[data-section="' + key + '"]');
  if (!group) return;
  group.hidden = !show;
  for (const input of group.querySelectorAll('input,select,button')) input.disabled = !show;
}

function setQuotaCount(next) {
  const nInput = form.elements?.n;
  const rangeInput = form.elements?.nRange;
  if (!nInput) return;
  const clamped = Math.max(1, Math.min(600, Math.round(Number(next) || 1)));
  nInput.value = String(clamped);
  if (rangeInput) rangeInput.value = String(Math.min(24, clamped));
  if (typeof form.oninput === 'function') form.oninput({ target: nInput });
}

function automatic() {
  return field('freq', 'Frecuencia de pago', '', 'Mensual', ['Mensual', 'Semanal', 'Quincenal', 'Fecha fija']) +
    section('count',
      '<div class="quotaControl"><div class="quotaHeader"><label for="quotaCountInput">Número de cuotas</label>' +
      '<div class="stepperRow"><button type="button" class="stepperBtn" aria-label="Menos cuotas" onclick="setQuotaCount((Number(form.elements.n.value)||1)-1)">−</button>' +
      '<input id="quotaCountInput" name="n" type="number" min="1" max="600" value="1" oninput="if(form.elements.nRange)form.elements.nRange.value=Math.min(24,Math.max(1,Number(this.value)||1))">' +
      '<button type="button" class="stepperBtn" aria-label="Más cuotas" onclick="setQuotaCount((Number(form.elements.n.value)||1)+1)">+</button></div></div>' +
      '<input class="tactileRange" name="nRange" type="range" min="1" max="24" value="1" aria-label="Deslizador de cuotas (1 a 24)" oninput="setQuotaCount(this.value)">' +
      '<div class="rangeTicks" aria-hidden="true"><span>1</span><span>6</span><span>12</span><span>18</span><span>24+</span></div></div>'
    ) +
    section('days', field('day1', 'Primer día del mes', 'number', '5') + field('day2', 'Segundo día del mes', 'number', '20')) +
    field('first', 'Primer vencimiento', 'date', today()) +
    field('mode', 'Cómo se cobra el interés', '', 'Sin interés', ['Sin interés', 'Por todo el plazo', 'Por período sobre monto inicial', 'Sobre saldo', 'Solo interés']) +
    section('rate', field('rate', 'Tasa (%)', 'text', '0'));
}

function syncAuto(enabled) {
  const freq = form.elements.freq.value, mode = form.elements.mode.value;
  showSection('count', enabled && freq !== 'Fecha fija');
  showSection('days', enabled && freq === 'Quincenal');
  showSection('rate', enabled && mode !== 'Sin interés');
  const rateLabel = form.elements.rate.parentNode.firstChild;
  rateLabel.textContent = mode === 'Por todo el plazo' ? 'Interés total (%)' : 'Interés por período (%)';
}

function calculated(p, v) {
  return plan(
    p,
    v.freq === 'Fecha fija' ? 1 : Number(v.n),
    v.mode === 'Sin interés' ? 0 : Number((v.rate || '0').replace(',', '.')),
    v.mode,
    v.freq,
    v.first,
    [Number(v.day1), Number(v.day2)]
  );
}

let manualIndex = 0;
function manualRow() {
  const key = ++manualIndex;
  return '<fieldset><legend>Cuota</legend>' +
    field('date_' + key, 'Vencimiento', 'date', today()) +
    field('capital_' + key, 'Capital (Bs)') +
    field('interest_' + key, 'Interés (Bs)', 'text', '0') +
    '<button type="button" onclick="this.closest(&quot;fieldset&quot;).remove();typeof updateLoanPreview===&quot;function&quot;&&updateLoanPreview()">Quitar cuota</button></fieldset>';
}

function renderPlanSummary(rows, principalCents) {
  const capTotal = rows.reduce((s, r) => s + r.capital, 0);
  const intTotal = rows.reduce((s, r) => s + r.interest, 0);
  const grandTotal = capTotal + intTotal;
  const diff = principalCents - capTotal;
  const balanceChip = diff === 0
    ? '<span class="badge ok">Capital cuadrado ✓</span>'
    : diff > 0
      ? '<span class="badge warn">Falta asignar ' + bs(diff) + ' de capital</span>'
      : '<span class="badge danger">Excede por ' + bs(-diff) + '</span>';
  const rowsHtml = rows.slice(0, 4).map((q, idx) =>
    '<div class="previewLine"><span>Cuota ' + (idx + 1) + ' · ' + dateText(q.date) + '</span>' + amountText(q.capital + q.interest) + '</div>'
  ).join('') + (rows.length > 4
    ? '<details class="previewMore"><summary>Ver todas las ' + rows.length + ' cuotas</summary>' +
      rows.slice(4).map((q, idx) => '<div class="previewLine"><span>Cuota ' + (idx + 5) + ' · ' + dateText(q.date) + '</span>' + amountText(q.capital + q.interest) + '</div>').join('') +
      '</details>'
    : '');
  return '<div class="liveSummary">' +
    '<div class="summaryStats"><div><span>Capital</span><b>' + bs(capTotal) + '</b></div>' +
    '<div><span>Interés</span><b>' + bs(intTotal) + '</b></div>' +
    '<div><span>Total a cobrar</span><b>' + bs(grandTotal) + '</b></div></div>' +
    (principalCents > 0 ? '<div class="summaryStatus">' + balanceChip + '</div>' : '') +
    rowsHtml + '</div>';
}

function applyQuickLoanAmount(val) {
  if (!form.elements?.p) return;
  form.elements.p.value = val;
  if (typeof form.oninput === 'function') form.oninput({ target: form.elements.p });
}

function newLoan(owner) {
  manualIndex = 0;
  const loanChips = '<div class="quickChips">' +
    ['500', '1000', '2000', '5000'].map(amt => '<button type="button" onclick="applyQuickLoanAmount(\'' + amt + '\')">Bs ' + amt + '</button>').join('') +
    '</div>';
  edit('Nuevo préstamo',
    heroAmountField('p', 'Monto entregado (Bs)') +
    loanChips +
    field('concept', 'Concepto o garantía (opcional)', 'text', '', null, 'placeholder="Ej. Capital tienda, moto..." maxlength="60"') +
    field('start', 'Fecha de entrega', 'date', today()) +
    field('method', 'Plan de pagos', '', 'Calcular automáticamente', ['Calcular automáticamente', 'Ingresar mis cuotas']) +
    section('auto', automatic()) +
    section('manual', '<div id="manualRows">' + manualRow() + '</div><button type="button" onclick="document.getElementById(&quot;manualRows&quot;).insertAdjacentHTML(&quot;beforeend&quot;,manualRow());updateLoanPreview()">Agregar cuota</button>') +
    '<div id="planPreview"></div>' +
    '<label class="receiptChoice"><input type="checkbox" name="receipt"> Adjuntar comprobante de entrega</label>',
    v => {
      const p = money(v.p);
      const rows = v.method === 'Ingresar mis cuotas'
        ? Object.keys(v).filter(k => k.startsWith('date_')).map(k => {
            const i = k.slice(5);
            return { date: v[k], capital: money(v['capital_' + i]), interest: money(v['interest_' + i]) };
          })
        : calculated(p, v);
      if (!rows.length) throw Error('Agregue al menos una cuota.');
      if (!v.start || !p || rows.some(q => !/^\d{4}-\d{2}-\d{2}$/.test(q.date) || q.date < v.start)) {
        throw Error('Todas las cuotas deben tener fecha igual o posterior a la entrega.');
      }
      if (rows.reduce((a, q) => a + q.capital, 0) !== p) {
        throw Error('La suma del capital de las cuotas debe coincidir con el monto entregado.');
      }
      const concept = (v.concept || '').trim();
      const l = { id: id(), client: owner, concept, label: 'Préstamo de ' + bs(p) + ' · ' + v.start, rows, history: [] };
      event(l, 'Entrega', { amount: p, terms: v, plan: structuredCopy(rows) });
      state.loans.push(l);
      save();
      detail(l.id);
      if (v.receipt) Android.attach(l.id, l.history[0].id);
      else showToast('Préstamo registrado · ' + bs(p), 'Adjuntar foto', "Android.attach('" + l.id + "','" + l.history[0].id + "')");
    }, 'Confirmar préstamo');

  function updateLoanPreview() {
    const box = document.getElementById('planPreview');
    const hero = fields.querySelector?.('.heroAmountInput');
    if (hero) scaleHeroInput(hero);
    if (!box || !form.elements) return;
    try {
      const v = Object.fromEntries(new FormData(form));
      const p = money(v.p);
      let rows;
      if (v.method === 'Ingresar mis cuotas') {
        rows = Object.keys(v).filter(k => k.startsWith('date_')).map(k => {
          const i = k.slice(5);
          let cap = 0, intr = 0;
          try { cap = money(v['capital_' + i]); } catch {}
          try { intr = money(v['interest_' + i] || '0'); } catch {}
          return { date: v[k], capital: cap, interest: intr };
        });
      } else {
        rows = calculated(p, v);
      }
      box.innerHTML = rows.length ? renderPlanSummary(rows, p) : '';
    } catch {
      box.innerHTML = '<p class="hintText">Completa el monto y las cuotas para ver el cronograma.</p>';
    }
  }

  window.updateLoanPreview = updateLoanPreview;
  function sync() {
    const auto = form.elements.method.value === 'Calcular automáticamente';
    showSection('auto', auto);
    showSection('manual', !auto);
    syncAuto(auto);
    updateLoanPreview();
  }
  form.onchange = sync;
  form.oninput = () => { error.textContent = ''; updateLoanPreview(); };
  sync();
}

const structuredCopy = x => JSON.parse(JSON.stringify(x));

function historyDetails(e) {
  const rows = x => (Array.isArray(x) ? x : [x]).map(q => '<p>' + dateText(q.date) + ' · Capital ' + bs(q.capital) + ' · Interés ' + bs(q.interest) + '</p>').join('');
  const parts = [];
  if (e.distribution) {
    parts.push('<p>Capital recibido ' + bs(money(e.distribution.c)) + ' · Interés recibido ' + bs(money(e.distribution.a)) + '</p>');
    if (Number(e.distribution.extra)) parts.push('<p>Excedente ' + bs(money(e.distribution.extra)) + '</p>');
  }
  if (e.forgiven != null) parts.push('<p>Interés perdonado ' + bs(e.forgiven) + '</p>');
  for (const [key, label] of [['plan', 'Plan inicial'], ['before', 'Antes'], ['after', 'Después']]) {
    if (e[key]) parts.push('<strong>' + label + '</strong>' + rows(e[key]));
  }
  return parts.length ? '<details><summary>Ver detalle</summary>' + parts.join('') + '</details>' : '';
}

function historyRow(e, ownerId = current) {
  const label = { Entrega: '↗ ENTREGADO', Cobro: '↙ COBRO', Liquidación: '↙ LIQUIDACIÓN', 'Cobro alquiler': '↙ COBRO ALQUILER', 'Abono parcial': '↙ ABONO ALQUILER', Inicio: '★ INICIO' }[e.kind] || e.kind;
  const type = e.kind === 'Entrega' ? 'outgoing' : ['Cobro', 'Liquidación', 'Cobro alquiler', 'Abono parcial'].includes(e.kind) ? 'incoming' : '';
  const buttons = [];
  if (e.photo) buttons.push(button('Ver comprobante', "Android.photo('" + e.photo + "')"));
  if (['Cobro', 'Entrega', 'Liquidación', 'Cobro alquiler', 'Abono parcial'].includes(e.kind)) buttons.push(button(e.photo ? 'Cambiar' : 'Adjuntar comprobante', "attach('" + e.id + "','" + ownerId + "')"));
  const details = historyDetails(e).replace('<details><summary>Ver detalle</summary>', '').replace('</details>', '');
  return '<details class="historyLine ' + type + '"><summary><strong>' + esc(label) + '</strong><span aria-hidden="true">⌄</span></summary><div>' +
    '<small>' + dateText(movementDate(e.time, true)) + '</small>' + (e.amount != null ? '<p>' + amountText(e.amount) + '</p>' : '') +
    (e.note ? '<p>' + esc(e.note) + '</p>' : '') + details + buttons.join('') + '</div></details>';
}

function buildLoanShareText(l, c, st) {
  const lines = [
    'Resumen de préstamo · ' + c.name,
    l.concept ? 'Concepto: ' + l.concept : '',
    'Monto original: ' + bs(st.principal),
    st.pending > 0 ? 'Saldo pendiente: ' + bs(st.pending) + ' (' + st.pendingRows + ' cuota(s))' : 'Estado: Saldado',
    ...l.rows.filter(r => r.capital + r.interest > 0).slice(0, 6).map((r, i) =>
      '• ' + readableDates(r.date) + ': ' + bs(r.capital + r.interest)
    )
  ].filter(Boolean);
  return lines.join('\n');
}

function shareLoanSummary(loanId) {
  const l = state.loans.find(x => x.id === loanId);
  if (!l || typeof Android.shareText !== 'function') return;
  const c = client(l);
  const st = loanStats(l, today());
  Android.shareText('Resumen de préstamo', buildLoanShareText(l, c, st));
}

function detail(key) {
  tab('detail');
  current = key;
  const day = today();
  const l = state.loans.find(x => x.id === key);
  const c = client(l);
  const st = loanStats(l, day);
  const canDeleteLoan = l.history.every(e => ['Entrega', 'Comprobante adjuntado', 'Comprobante cambiado', 'Comprobante anterior'].includes(e.kind));
  const total = st.pending;

  view.innerHTML =
    '<div class="detailHeader"><div><h2>' + esc(c.name) + '</h2><p>' + loanCaption(l) + '</p></div>' +
    '<span class="badge ' + (st.status === 'En mora' ? 'danger' : st.status === 'Saldado' ? 'ok' : 'info') + '">' + esc(st.status) + '</span></div>' +
    contactActions(c) +
    '<section class="progressCard progressCardRing">' +
    '<div class="progressRingWrap"><progress class="progressRing" value="' + st.pct + '" max="100" aria-label="Capital recuperado: ' + st.pct + '%" style="--value:' + st.pct + '"></progress>' +
    '<div class="progressRingCenter" aria-hidden="true"><span>' + st.pct + '%</span><small>pagado</small></div></div>' +
    '<div class="progressDetails"><div class="progressTop"><span>' + (total ? 'Pendiente · ' + amountText(total) : 'Préstamo saldado') + '</span></div>' +
    (total ? '<p class="metaMuted">Capital ' + bs(st.capitalPending) + ' · Interés ' + bs(st.interestPending) + '</p>' : '<p class="metaMuted">Todas las cuotas fueron cubiertas.</p>') +
    '</div></section>' +
    '<div class="toolbarRow">' +
    (total ? button('Liquidar préstamo', 'settle()', 'primary') + button('Recalcular plan pendiente', 'replan()') : '') +
    (typeof Android.shareText === 'function' ? button('Compartir resumen', "shareLoanSummary('" + l.id + "')") : '') +
    '</div>' +
    '<div class="staggerList">' +
    l.rows.map((q, i) => {
      const due = q.capital + q.interest;
      if (!due) return '';
      const late = q.date < day ? diffDays(q.date, day) : 0;
      const badge = late > 0
        ? '<span class="badge danger">Vencida · ' + late + ' d</span>'
        : q.date === day ? '<span class="badge warn">Hoy</span>' : '';
      return '<article class="' + (late > 0 ? 'isLate' : '') + '">' +
        '<div class="cardTop"><div><strong>Cuota ' + (i + 1) + ' de ' + l.rows.length + '</strong> ' + badge + '</div>' + amountText(due) + '</div>' +
        dateText(q.date) + '<p>Capital ' + bs(q.capital) + ' · Interés ' + bs(q.interest) + '</p>' +
        '<div class="cardActions">' + button('Registrar cobro', 'pay(' + i + ')', 'primary') + button('Modificar acuerdo', 'adjust(' + i + ')') + '</div></article>';
    }).join('') +
    '</div>' +
    '<div class="toolbarRow">' +
    (canUndo(l) ? button('Corregir último movimiento', 'undo()') : '') +
    (canDeleteLoan ? button('Anular préstamo erróneo', 'removeWrongLoan()', 'dangerBtn') : '') +
    '</div>' +
    '<h3>Historial</h3>' + l.history.slice().reverse().map(historyRow).join('');
  for (const listEl of view.querySelectorAll?.('.staggerList') || []) applyStagger(listEl);
  syncProgressRing(view);
}

const loan = () => state.loans.find(l => l.id === current);

function removeWrongLoan() {
  const l = loan();
  if (!l) return;
  edit('Anular préstamo erróneo',
    '<p>Este préstamo aún no tiene cobros registrados. Si fue creado por error, puedes eliminarlo de la cartera.</p>' +
    field('confirmText', 'Escribe ELIMINAR para confirmar', 'text', '', null, 'placeholder="ELIMINAR"'),
    v => {
      if (String(v.confirmText || '').trim().toUpperCase() !== 'ELIMINAR') {
        throw Error('Escribe ELIMINAR para confirmar.');
      }
      state.loans = state.loans.filter(x => x.id !== l.id);
      save();
      clients();
      showToast('Préstamo eliminado.');
    }, 'Eliminar préstamo');
}

function adjust(i) {
  const l = loan(), q = l.rows[i];
  edit('Modificar acuerdo',
    field('date', 'Nuevo vencimiento', 'date', q.date) +
    field('interest', 'Nuevo interés pendiente (Bs)', 'text', (q.interest / 100).toFixed(2)) +
    field('note', 'Motivo del cambio'),
    v => {
      if (!v.date || !v.note.trim()) throw Error('Indique fecha y motivo.');
      const next = { ...q, date: v.date, interest: money(v.interest) };
      event(l, 'Cambio de acuerdo', { rowIndex: i, beforeRows: structuredCopy(l.rows), before: { ...q }, after: next, note: v.note });
      l.rows[i] = next;
      save();
      detail(current);
      showToast('Acuerdo modificado.');
    }, 'Guardar acuerdo');
}

function applyQuickPayAmount(val) {
  if (!form.elements?.received) return;
  form.elements.received.value = val;
  form.elements.received.dispatchEvent?.(new Event('input', { bubbles: true }));
  if (typeof form.oninput === 'function') form.oninput({ target: form.elements.received });
}

function pay(i, returnToAgenda = false) {
  const l = loan(), q = l.rows[i], due = q.capital + q.interest;
  const quickChips = '<div class="quickChips">' +
    '<button type="button" onclick="applyQuickPayAmount(\'' + (due / 100).toFixed(2) + '\')">Cuota exacta (' + bs(due) + ')</button>' +
    (q.interest > 0 && q.capital > 0 ? '<button type="button" onclick="applyQuickPayAmount(\'' + (q.interest / 100).toFixed(2) + '\')">Solo interés (' + bs(q.interest) + ')</button>' : '') +
    '</div>';

  edit('Registrar cobro',
    '<p class="metaMuted">Cuota ' + (i + 1) + ' de ' + l.rows.length + ' · ' + dateText(q.date) + ' · Capital ' + bs(q.capital) + ' + Interés ' + bs(q.interest) + '</p>' +
    heroAmountField('received', '¿Cuánto recibió? (Bs)', (due / 100).toFixed(2)) +
    quickChips +
    section('partial',
      field('action', 'Monto faltante', '', 'Dejar pendiente', ['Dejar pendiente', 'Reprogramar', 'Perdonar']) +
      section('when', field('date', 'Nuevo vencimiento', 'date', q.date)) +
      section('allocation', field('interestPart', 'Parte destinada a interés (Bs)', 'text', '0'))
    ) +
    section('excess', field('target', 'Aplicar el excedente primero a', '', 'Capital', ['Capital', 'Interés'])) +
    '<div id="payPreview"></div>',
    v => {
      let receivedCents, interestPartCents;
      if (v.received !== undefined) {
        receivedCents = money(v.received);
        const applied = Math.min(receivedCents, due);
        interestPartCents = applied === due ? q.interest : q.capital === 0 ? applied : q.interest === 0 ? 0 : money(v.interestPart);
      } else {
        const c = money(v.c), a = money(v.a), extra = money(v.extra);
        if (c > q.capital || a > q.interest || !(a + c + extra)) throw Error('Revise los importes recibidos y el excedente.');
        receivedCents = c + a + extra;
        interestPartCents = a;
      }

      const calc = typeof previewPay === 'function'
        ? previewPay(l.rows, i, receivedCents, interestPartCents, v.action, v.date, v.target)
        : (() => {
            const applied = Math.min(receivedCents, due);
            const toInterest = interestPartCents;
            const toCapital = applied - toInterest;
            if (toInterest > applied || toInterest > q.interest || toCapital > q.capital) throw Error('Revise cuánto corresponde a capital e interés.');
            const extra = receivedCents - applied;
            const rows = structuredCopy(l.rows), row = rows[i];
            row.capital -= toCapital; row.interest -= toInterest;
            const effectiveAction = v.action || 'Dejar pendiente';
            if (effectiveAction === 'Perdonar') { row.capital = 0; row.interest = 0; }
            if (effectiveAction === 'Reprogramar') { if (!v.date) throw Error('Elija la nueva fecha.'); row.date = v.date; }
            let left = extra;
            for (const k of (v.target === 'Capital' ? ['capital', 'interest'] : ['interest', 'capital'])) {
              for (const r of rows.filter(x => x !== row).sort((a, b) => a.date.localeCompare(b.date))) {
                const use = Math.min(left, r[k]); r[k] -= use; left -= use;
              }
            }
            if (left) throw Error('El excedente supera el saldo de las otras cuotas.');
            return { toCapital, toInterest, extra, effectiveAction, nextRows: rows };
          })();

      const dist = {
        ...v,
        c: String(calc.toCapital / 100),
        a: String(calc.toInterest / 100),
        extra: String(calc.extra / 100),
        action: v.action || 'Dejar pendiente'
      };
      event(l, 'Cobro', { amount: receivedCents, before: structuredCopy(l.rows), after: structuredCopy(calc.nextRows), distribution: dist, note: dist.action });
      l.rows = calc.nextRows;
      save();
      const paymentEventId = l.history[l.history.length - 1].id;
      if (returnToAgenda) agenda();
      else detail(current);
      showToast('Cobro registrado · ' + bs(receivedCents), 'Adjuntar foto', "Android.attach('" + l.id + "','" + paymentEventId + "')");
    }, 'Registrar cobro');

  if (!form.elements) return;
  let manualInterestEdit = false;
  function sync(e) {
    error.textContent = '';
    const hero = fields.querySelector?.('.heroAmountInput');
    if (hero) scaleHeroInput(hero);
    let received = 0;
    try { received = money(form.elements.received.value); } catch { received = 0; }
    const partial = received > 0 && received < due;
    showSection('partial', partial);
    showSection('when', partial && form.elements.action.value === 'Reprogramar');
    showSection('allocation', partial && q.capital > 0 && q.interest > 0);
    showSection('excess', received > due);
    if (e?.target?.name === 'interestPart') manualInterestEdit = true;
    if (!e || e.target.name === 'received') {
      if (!manualInterestEdit || received < moneySafe(form.elements.interestPart.value)) {
        form.elements.interestPart.value = (Math.min(received, q.interest) / 100).toFixed(2);
      }
    }
    renderPayPreview(received);
  }

  function moneySafe(v) { try { return money(v); } catch { return 0; } }

  function renderPayPreview(received) {
    const box = document.getElementById('payPreview');
    const card = fields.querySelector?.('.amountInputCard');
    if (card?.dataset) {
      card.dataset.state = !(received > 0) ? 'empty' : received === due ? 'exact' : received < due ? 'partial' : 'excess';
    }
    if (!box) return;
    if (!(received > 0)) {
      box.innerHTML = '<div class="liveSummary"><span class="badge warn">Ingresa un monto mayor a cero</span></div>';
      return;
    }
    try {
      const applied = Math.min(received, due);
      const interestPart = applied === due ? q.interest : q.capital === 0 ? applied : q.interest === 0 ? 0 : money(form.elements.interestPart.value);
      const calc = previewPay(l.rows, i, received, interestPart, form.elements.action?.value, form.elements.date?.value, form.elements.target?.value);
      const coverPct = due > 0 ? Math.min(100, Math.round((applied * 100) / due)) : 100;
      let extraHtml = '';
      if (calc.futureApplied.length) {
        extraHtml = '<div class="previewSubTitle">Excedente aplicado a otras cuotas:</div>' +
          calc.futureApplied.map(f => '<div class="previewLine"><span>Cuota ' + (f.index + 1) + ' (' + dateText(f.date) + ')</span><strong>−' + bs(f.totalUsed) + '</strong></div>').join('');
      }
      box.innerHTML = '<div class="liveSummary">' +
        '<div class="progressBar compactBar" aria-hidden="true"><span style="width:' + coverPct + '%"></span></div>' +
        '<div class="summaryStats"><div><span>A interés</span><b>' + bs(calc.toInterest) + '</b></div>' +
        '<div><span>A capital</span><b>' + bs(calc.toCapital) + '</b></div>' +
        '<div><span>' + (calc.extra > 0 ? 'Excedente' : 'Saldo cuota') + '</span><b>' + bs(calc.extra > 0 ? calc.extra : calc.remainingOnRow) + '</b></div></div>' +
        extraHtml + '</div>';
    } catch (ex) {
      box.innerHTML = '<div class="liveSummary"><span class="badge danger">' + esc(ex.message) + '</span></div>';
    }
  }

  form.oninput = sync;
  form.onchange = sync;
  sync();
}

function settle() {
  const l = loan();
  const c = l.rows.reduce((s, q) => s + q.capital, 0);
  const a = l.rows.reduce((s, q) => s + q.interest, 0);
  edit('Liquidación anticipada',
    '<p class="metaMuted">Capital pendiente ' + bs(c) + ' · Interés pendiente ' + bs(a) + '</p>' +
    field('a', 'Interés acordado a cobrar (Bs)', 'text', (a / 100).toFixed(2)) +
    '<div id="settlePreview"></div>',
    v => {
      const amount = money(v.a);
      if (amount > a) throw Error('El importe supera el interés pendiente.');
      event(l, 'Liquidación', { amount: c + amount, before: structuredCopy(l.rows), capital: c, interest: amount, forgiven: a - amount });
      l.rows = [];
      save();
      const evId = l.history[l.history.length - 1].id;
      detail(current);
      showToast('Préstamo liquidado · ' + bs(c + amount), 'Adjuntar foto', "Android.attach('" + l.id + "','" + evId + "')");
    }, 'Confirmar liquidación');

  function updateSettlePreview() {
    const box = document.getElementById('settlePreview');
    if (!box || !form.elements?.a) return;
    try {
      const amount = money(form.elements.a.value);
      if (amount > a) {
        box.innerHTML = '<div class="liveSummary"><span class="badge danger">Supera el interés pendiente (' + bs(a) + ')</span></div>';
        return;
      }
      box.innerHTML = '<div class="liveSummary"><div class="summaryStats">' +
        '<div><span>Capital</span><b>' + bs(c) + '</b></div>' +
        '<div><span>Interés</span><b>' + bs(amount) + '</b></div>' +
        '<div><span>Perdonado</span><b>' + bs(a - amount) + '</b></div></div>' +
        '<div class="previewLine"><span>Total a recibir hoy</span>' + amountText(c + amount) + '</div></div>';
    } catch {
      box.innerHTML = '';
    }
  }
  form.oninput = () => { error.textContent = ''; updateSettlePreview(); };
  updateSettlePreview();
}

function attach(e, ownerId = current) { Android.attach(ownerId, e); }

function attached(key, e, file) {
  const targetLoan = state.loans.find(x => x.id === key);
  const targetRental = !targetLoan ? (state.rentals || []).find(x => x.id === key) : null;
  const target = targetLoan || targetRental;
  if (!target) return;
  const entry = (target.history || []).find(x => x.id === e);
  if (!entry || entry.photo === file) return;
  const old = entry.photo;
  if (old && !target.history.some(item => item !== entry && item.photo === old)) event(target, 'Comprobante anterior', { movement: e, photo: old });
  entry.photo = file;
  event(target, old ? 'Comprobante cambiado' : 'Comprobante adjuntado', { movement: e, photo: file });
  save();
  if (view.querySelector?.('#missingList')) missingReceipts();
  else if (targetRental) rentalDetail(key);
  else detail(key);
  showToast('Comprobante guardado.');
}

function latest(l) {
  return l.history.filter(e => !['Comprobante adjuntado', 'Comprobante cambiado', 'Comprobante anterior'].includes(e.kind)).slice(-1)[0];
}

function canUndo(l) {
  return ['Cobro', 'Liquidación', 'Cambio de plan', 'Cambio de acuerdo'].includes(latest(l)?.kind);
}

function undo() {
  const l = loan(), last = latest(l);
  if (!canUndo(l)) return;
  edit('Anular movimiento', field('note', 'Motivo de corrección'), v => {
    if (!v.note.trim()) throw Error('Indique un motivo.');
    event(l, 'Anulación', { movement: last.id, note: v.note, before: structuredCopy(l.rows) });
    if (last.kind === 'Cambio de acuerdo') {
      if (last.beforeRows) l.rows = structuredCopy(last.beforeRows);
      else {
        const idx = l.rows.findIndex(r => r.date === last.after.date && r.interest === last.after.interest && r.capital === last.after.capital);
        if (idx >= 0) l.rows[idx] = structuredCopy(last.before);
      }
    } else {
      l.rows = structuredCopy(last.before);
    }
    save();
    detail(current);
    showToast('Movimiento anulado.');
  }, 'Anular movimiento');
}

function replan() {
  const l = loan(), p = l.rows.reduce((s, q) => s + q.capital, 0);
  edit('Nuevo acuerdo',
    '<p class="metaMuted">Capital pendiente a reprogramar: ' + bs(p) + '</p>' +
    automatic() +
    field('note', 'Motivo del acuerdo') +
    '<div id="replanPreview"></div>',
    v => {
      if (!v.note.trim()) throw Error('Indique un motivo.');
      const rows = calculated(p, v);
      event(l, 'Cambio de plan', { before: structuredCopy(l.rows), after: structuredCopy(rows), terms: v, note: v.note });
      l.rows = rows;
      save();
      detail(current);
      showToast('Plan recalculado.');
    }, 'Aplicar nuevo plan');

  function updateReplanPreview() {
    const box = document.getElementById('replanPreview');
    if (!box || !form.elements) return;
    try {
      const v = Object.fromEntries(new FormData(form));
      const rows = calculated(p, v);
      box.innerHTML = renderPlanSummary(rows, p);
    } catch {
      box.innerHTML = '';
    }
  }
  form.onchange = () => { syncAuto(true); updateReplanPreview(); };
  form.oninput = () => { error.textContent = ''; updateReplanPreview(); };
  syncAuto(true);
  updateReplanPreview();
}

function backup() {
  tab('backup');
  const sha1 = typeof Android.signingSha1 === 'function' ? Android.signingSha1() : '';
  const pkg = typeof Android.appId === 'function' ? Android.appId() : 'bo.prestamos.local';
  view.innerHTML = '<h2>Respaldo</h2>' +
    '<article><h3>Copia portátil (.zip)</h3><p>Guarda un archivo en la app de Drive, tarjeta SD o USB sin configuración adicional. Incluye registros, historial y comprobantes.</p>' +
    '<div class="cardActions">' + button('Guardar copia fuera del celular', 'Android.exportCopy()', 'primary') + button('Restaurar desde archivo', 'Android.importCopy()') + '</div></article>' +
    '<article><h3>Google Drive automático</h3><p>Cada dos días a las 23:00 · Bolivia</p>' +
    '<p class="metaMuted">' + esc(readableDates(Android.status()).replace(/(\d{4})T(\d{2}:\d{2})(?::[\d.]+)?/g, '$1 · $2')) + '</p>' +
    '<div class="cardActions">' + button('Conectar Google Drive', 'Android.connect()') + button('Respaldar ahora', 'Android.backup()', 'primary') + button('Ver copias disponibles', 'Android.restore()') + '</div>' +
    '<details class="oauthGuide"><summary>Cómo habilitar Google Drive automático</summary>' +
    '<p class="hintText">1. En Google Cloud Console habilita <b>Google Drive API</b>.<br>' +
    '2. En Pantalla de consentimiento OAuth agrega el scope <code>drive.appdata</code> y tu correo como usuario de prueba.<br>' +
    '3. Crea un cliente OAuth tipo <b>Android</b> con estos datos:</p>' +
    '<p class="oauthData"><b>Paquete:</b> <code>' + esc(pkg) + '</code>' + (sha1 ? '<br><b>SHA-1:</b> <code>' + esc(sha1) + '</code>' : '') + '</p>' +
    (sha1 && typeof Android.copyText === 'function' ? button('Copiar SHA-1', "Android.copyText('SHA-1','" + esc(sha1) + "')") : '') +
    '</details></article>' +
    devCreditHtml();
}

agenda();
