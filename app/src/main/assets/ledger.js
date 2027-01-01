'use strict';

function money(value) {
  const s = String(value).trim().replace(',', '.');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) throw Error('Ingrese un importe válido con hasta dos decimales.');
  return Math.round(Number(s) * 100);
}

function dateAt(first, index, frequency, days) {
  const d = new Date(first + 'T12:00:00Z');
  if (isNaN(d)) throw Error('Revise el primer vencimiento.');
  if (frequency === 'Semanal') d.setUTCDate(d.getUTCDate() + 7 * index);
  if (frequency === 'Mensual') {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + index);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  if (frequency === 'Quincenal') {
    const [a, b] = days;
    if (!(a >= 1 && a < b && b <= 31 && Number.isInteger(a) && Number.isInteger(b))) {
      throw Error('Elija dos días distintos entre 1 y 31 para meses de cualquier duración. O use fechas manuales.');
    }
    while (true) {
      const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      if ([Math.min(a, last - 1), Math.min(b, last)].includes(d.getUTCDate()) && index-- === 0) break;
      d.setUTCDate(d.getUTCDate() + 1);
    }
  }
  return d.toISOString().slice(0, 10);
}

function addDays(isoDate, delta) {
  const d = new Date(isoDate + 'T12:00:00Z');
  if (isNaN(d)) throw Error('Fecha inválida.');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function nextMonthlyDate(billingDay, fromIso) {
  const d = new Date(fromIso + 'T12:00:00Z');
  if (isNaN(d) || !(Number.isInteger(billingDay) && billingDay >= 1 && billingDay <= 31)) {
    throw Error('Revise fecha y día de cobro mensual.');
  }
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(billingDay, last));
  return d.toISOString().slice(0, 10);
}

function plan(p, n, rate, mode, frequency, first, days) {
  if (!(p > 0 && Number.isInteger(n) && n > 0 && n <= 600 && Number.isFinite(rate) && rate >= 0)) {
    throw Error('Revise monto, cuotas y tasa.');
  }
  if (frequency === 'Fecha fija' && n !== 1) {
    throw Error('Para una fecha fija indique una sola cuota.');
  }
  let rest = p;
  return Array.from({ length: n }, (_, i) => {
    const split = x => Math.floor(x / n) + (i < x % n ? 1 : 0);
    const capital = mode === 'Solo interés' ? (i === n - 1 ? p : 0) : split(p);
    const interest = mode === 'Por todo el plazo'
      ? split(Math.round(p * rate / 100))
      : Math.round((mode === 'Sobre saldo' ? rest : p) * rate / 100);
    rest -= capital;
    return { date: dateAt(first, i, frequency, days), capital, interest };
  });
}

function daysBetween(fromIso, toIso) {
  const a = new Date(fromIso + 'T12:00:00Z');
  const b = new Date(toIso + 'T12:00:00Z');
  if (isNaN(a) || isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
}

function previewPay(rows, index, receivedCents, interestPartCents, action, newDate, target) {
  const q = rows[index];
  if (!q) throw Error('Cuota no encontrada.');
  const due = q.capital + q.interest;
  if (!(receivedCents > 0)) throw Error('Ingrese un monto mayor a cero.');

  const applied = Math.min(receivedCents, due);
  const toInterest = applied === due
    ? q.interest
    : q.capital === 0
      ? applied
      : q.interest === 0
        ? 0
        : interestPartCents;

  if (!Number.isInteger(toInterest) || toInterest < 0 || toInterest > applied || toInterest > q.interest || (applied - toInterest) > q.capital) {
    throw Error('Revise cuánto corresponde a capital e interés.');
  }

  const toCapital = applied - toInterest;
  const extra = receivedCents - applied;
  const copy = rows.map(r => ({ ...r }));
  const row = copy[index];
  row.capital -= toCapital;
  row.interest -= toInterest;

  const effectiveAction = applied < due ? (action || 'Dejar pendiente') : 'Completado';
  let forgivenCapital = 0;
  let forgivenInterest = 0;
  if (effectiveAction === 'Perdonar') {
    forgivenCapital = row.capital;
    forgivenInterest = row.interest;
    row.capital = 0;
    row.interest = 0;
  } else if (effectiveAction === 'Reprogramar') {
    if (!newDate || !/^\d{4}-\d{2}-\d{2}$/.test(newDate)) throw Error('Elija la nueva fecha.');
    row.date = newDate;
  }

  const futureApplied = [];
  let left = extra;
  const order = target === 'Capital' ? ['capital', 'interest'] : ['interest', 'capital'];
  const others = copy
    .map((r, idx) => ({ r, idx }))
    .filter(x => x.idx !== index && (x.r.capital + x.r.interest) > 0)
    .sort((a, b) => a.r.date.localeCompare(b.r.date));

  const perRow = new Map();
  for (const k of order) {
    for (const { r, idx } of others) {
      if (left <= 0) break;
      const use = Math.min(left, r[k]);
      if (use > 0) {
        r[k] -= use;
        left -= use;
        const entry = perRow.get(idx) || { index: idx, date: r.date, capitalUsed: 0, interestUsed: 0 };
        if (k === 'capital') entry.capitalUsed += use;
        else entry.interestUsed += use;
        perRow.set(idx, entry);
      }
    }
  }
  if (left > 0) throw Error('El excedente supera el saldo de las otras cuotas.');
  for (const entry of perRow.values()) {
    futureApplied.push({ ...entry, totalUsed: entry.capitalUsed + entry.interestUsed });
  }
  futureApplied.sort((a, b) => a.date.localeCompare(b.date));

  return {
    applied,
    toCapital,
    toInterest,
    extra,
    effectiveAction,
    forgivenCapital,
    forgivenInterest,
    remainingOnRow: row.capital + row.interest,
    futureApplied,
    nextRows: copy
  };
}

function portfolioSummary(loans, todayStr) {
  let total = 0, capital = 0, interest = 0, overdue = 0, overdueCount = 0, dueToday = 0, dueTodayCount = 0;
  for (const loan of loans) {
    for (const row of loan.rows) {
      const amount = row.capital + row.interest;
      if (amount <= 0) continue;
      total += amount;
      capital += row.capital;
      interest += row.interest;
      if (row.date < todayStr) {
        overdue += amount;
        overdueCount++;
      } else if (row.date === todayStr) {
        dueToday += amount;
        dueTodayCount++;
      }
    }
  }
  return { total, capital, interest, overdue, overdueCount, dueToday, dueTodayCount };
}

function rentalSummary(rentals, todayStr) {
  let total = 0, overdue = 0, overdueCount = 0, dueToday = 0, dueTodayCount = 0, activeCount = 0;
  for (const r of rentals || []) {
    if (r.active === false) continue;
    activeCount++;
    const amount = Number(r.pendingAmount || 0);
    if (!(amount > 0) || !r.nextDueDate) continue;
    total += amount;
    if (r.nextDueDate < todayStr) {
      overdue += amount;
      overdueCount++;
    } else if (r.nextDueDate === todayStr) {
      dueToday += amount;
      dueTodayCount++;
    }
  }
  return { total, overdue, overdueCount, dueToday, dueTodayCount, activeCount };
}

function collectDueReminders(data, todayStr) {
  const tomorrowStr = addDays(todayStr, 1);
  const fmtBs = c => 'Bs ' + (c / 100).toFixed(2);
  const clientNames = new Map((data.clients || []).map(c => [c.id, c.name]));
  const clientPhones = new Map((data.clients || []).map(c => [c.id, c.phone || '']));
  const alerts = [];

  for (const loan of data.loans || []) {
    const name = clientNames.get(loan.client) || 'Cliente';
    const phone = clientPhones.get(loan.client) || '';
    const totalRows = (loan.rows || []).length;
    (loan.rows || []).forEach((row, idx) => {
      const amount = row.capital + row.interest;
      if (amount <= 0 || (row.date !== todayStr && row.date !== tomorrowStr)) return;
      const timing = row.date === todayStr ? 'today' : 'tomorrow';
      const detailLabel = 'Cuota ' + (idx + 1) + ' de ' + totalRows + (loan.concept ? ' · ' + loan.concept : '');
      const title = timing === 'today' ? 'Cobro para hoy · Préstamo' : 'Recordatorio para mañana · Préstamo';
      const message = timing === 'today'
        ? name + ' debe pagar ' + fmtBs(amount) + ' hoy (' + detailLabel + ').'
        : 'Mañana toca cobrar ' + fmtBs(amount) + ' a ' + name + ' (' + detailLabel + ').';
      const whatsappText = timing === 'today'
        ? 'Hola ' + name + ', te recuerdo que hoy corresponde el pago de ' + fmtBs(amount) + ' (' + detailLabel + ').'
        : 'Hola ' + name + ', te recuerdo que mañana corresponde el pago de ' + fmtBs(amount) + ' (' + detailLabel + ').';
      alerts.push({
        key: 'loan|' + loan.id + '|' + idx + '|' + row.date + '|' + timing,
        kind: 'loan',
        id: loan.id,
        rowIndex: idx,
        timing,
        personName: name,
        phone,
        unit: detailLabel,
        amount,
        dueDate: row.date,
        title,
        message,
        whatsappText
      });
    });
  }

  for (const r of data.rentals || []) {
    if (r.active === false) continue;
    const amount = Number(r.pendingAmount || 0);
    if (!(amount > 0) || (r.nextDueDate !== todayStr && r.nextDueDate !== tomorrowStr)) continue;
    const timing = r.nextDueDate === todayStr ? 'today' : 'tomorrow';
    const name = r.tenant?.name || 'Inquilino';
    const phone = r.tenant?.phone || '';
    const unit = r.tenant?.unit ? r.tenant.unit : 'Alquiler mensual';
    const title = timing === 'today' ? 'Cobro para hoy · Alquiler' : 'Recordatorio para mañana · Alquiler';
    const message = timing === 'today'
      ? name + ' debe pagar ' + fmtBs(amount) + ' hoy por alquiler (' + unit + ').'
      : 'Mañana toca cobrar ' + fmtBs(amount) + ' de alquiler a ' + name + ' (' + unit + ').';
    const whatsappText = timing === 'today'
      ? 'Hola ' + name + ', te recuerdo que hoy vence tu alquiler de ' + fmtBs(amount) + ' (' + unit + ').'
      : 'Hola ' + name + ', te recuerdo que mañana vence tu alquiler de ' + fmtBs(amount) + ' (' + unit + ').';
    alerts.push({
      key: 'rental|' + r.id + '|' + r.nextDueDate + '|' + timing,
      kind: 'rental',
      id: r.id,
      timing,
      personName: name,
      phone,
      unit,
      amount,
      dueDate: r.nextDueDate,
      title,
      message,
      whatsappText
    });
  }

  alerts.sort((a, b) => (a.timing === b.timing ? a.personName.localeCompare(b.personName, 'es') : a.timing === 'today' ? -1 : 1));
  return alerts;
}

if (typeof module !== 'undefined') {
  module.exports = { money, plan, dateAt, addDays, nextMonthlyDate, daysBetween, previewPay, portfolioSummary, rentalSummary, collectDueReminders };
}
