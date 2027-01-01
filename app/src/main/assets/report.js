'use strict';

const reportDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/La_Paz' });

function reportEntries(data, filter = {}) {
  if (filter.from && filter.to && filter.from > filter.to) throw Error('La fecha final debe ser igual o posterior a la inicial.');
  const entries = [];
  let delivered = 0, collected = 0;
  const wantLoans = !filter.type || filter.type === 'loans';
  const wantRentals = (!filter.type || filter.type === 'rentals') && !filter.loan;

  if (wantLoans) {
    for (const loan of data.loans || []) {
      if ((filter.person && loan.client !== filter.person) || (filter.loan && loan.id !== filter.loan)) continue;
      const cancelled = new Set(loan.history.filter(e => e.kind === 'Anulación').map(e => e.movement));
      for (const event of loan.history) {
        const date = (event.kind === 'Entrega' && event.terms?.start) || reportDay.format(new Date(event.time));
        if ((filter.from && date < filter.from) || (filter.to && date > filter.to)) continue;
        const voided = cancelled.has(event.id);
        if (!voided && event.kind === 'Entrega') delivered += event.amount;
        if (!voided && ['Cobro', 'Liquidación'].includes(event.kind)) collected += event.amount;
        entries.push({ loan, event, date, voided });
      }
    }
  }

  if (wantRentals) {
    for (const rental of data.rentals || []) {
      if (filter.person && rental.id !== filter.person && filter.person !== 'rental:' + rental.id) continue;
      const cancelled = new Set((rental.history || []).filter(e => e.kind === 'Anulación').map(e => e.movement));
      for (const event of rental.history || []) {
        const date = reportDay.format(new Date(event.time));
        if ((filter.from && date < filter.from) || (filter.to && date > filter.to)) continue;
        const voided = cancelled.has(event.id);
        if (!voided && ['Cobro alquiler', 'Abono parcial'].includes(event.kind)) collected += (event.amount || 0);
        entries.push({ rental, event, date, voided });
      }
    }
  }

  entries.sort((a, b) => a.date.localeCompare(b.date) || a.event.time.localeCompare(b.event.time));
  return { entries, delivered, collected };
}

function buildReportShareText(personLabel, loanLabel, period, delivered, collected, count) {
  const net = collected - delivered;
  return [
    'Reporte · Mis préstamos',
    personLabel + ' · ' + loanLabel,
    'Período: ' + period,
    'Entregado: ' + bs(delivered),
    'Cobrado: ' + bs(collected),
    'Diferencia neta: ' + (net >= 0 ? '+' : '−') + bs(Math.abs(net)),
    'Movimientos: ' + count
  ].join('\n');
}

function reports(person = '', selectedLoan = '') {
  tab('reports');
  const options = (items, selected, label) => items.map(item =>
    '<option value="' + esc(item.id) + '" ' + (item.id === selected ? 'selected' : '') + '>' + esc(label(item)) + '</option>'
  ).join('');
  const rentalsList = state.rentals || [];
  const rentalOpts = rentalsList.length
    ? '<optgroup label="Inquilinos (Alquileres)">' + rentalsList.map(r =>
        '<option value="' + esc(r.id) + '" ' + (r.id === person ? 'selected' : '') + '>' + esc(r.tenant?.name || 'Inquilino') + (r.tenant?.unit ? ' · ' + esc(r.tenant.unit) : '') + '</option>'
      ).join('') + '</optgroup>'
    : '';

  view.innerHTML = '<h2>Reportes</h2><form id="reportFilters">' +
    '<label>Tipo de registro<select name="type"><option value="">Préstamos y alquileres</option><option value="loans">Solo préstamos</option><option value="rentals">Solo alquileres</option></select></label>' +
    '<label>Persona<select name="person"><option value="">Todas las personas</option>' +
    (state.clients.length ? '<optgroup label="Clientes (Préstamos)">' + options(state.clients, person, c => c.name) + '</optgroup>' : '') +
    rentalOpts + '</select></label>' +
    '<label>Préstamo<select name="loan"></select></label>' +
    '<div class="dates">' + field('from', 'Desde (opcional)', 'date') + field('to', 'Hasta (opcional)', 'date') + '</div>' +
    '<button type="submit" class="primary">Generar reporte</button><p role="alert" id="reportError"></p></form>' +
    '<section id="reportResult"></section>';

  const filters = document.getElementById('reportFilters'), result = document.getElementById('reportResult');

  function loadLoans(selected) {
    const owner = filters.elements.person.value;
    const type = filters.elements.type?.value || '';
    if (type === 'rentals') {
      filters.elements.loan.innerHTML = '<option value="">No aplica para alquileres</option>';
      filters.elements.loan.disabled = true;
      return;
    }
    filters.elements.loan.disabled = false;
    const loans = state.loans.filter(l => !owner || l.client === owner);
    filters.elements.loan.innerHTML = '<option value="">Todos los préstamos</option>' + options(loans, selected, l => {
      const position = state.loans.filter(other => other.client === l.client).findIndex(other => other.id === l.id) + 1;
      const concept = l.concept ? ' · ' + l.concept : '';
      return (owner ? '' : client(l).name + ' · ') + 'N.º ' + position + concept + ' · ' + readableDates(l.label);
    });
  }

  loadLoans(selectedLoan);
  filters.oninput = () => { result.innerHTML = ''; document.getElementById('reportError').textContent = ''; };
  filters.elements.person.onchange = () => loadLoans('');
  if (filters.elements.type) filters.elements.type.onchange = () => loadLoans('');
  filters.onsubmit = e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(filters));
    try {
      const { entries, delivered, collected } = reportEntries(state, f);
      const net = collected - delivered;
      const period = f.from || f.to
        ? [(f.from ? 'Desde ' + readableDates(f.from) : ''), (f.to ? 'Hasta ' + readableDates(f.to) : '')].filter(Boolean).join(' · ')
        : 'Todo el historial';
      const personLabel = filters.elements.person.selectedOptions[0].textContent;
      const loanLabel = filters.elements.loan.selectedOptions?.[0]?.textContent || 'Todos';
      const sharePayload = buildReportShareText(personLabel, loanLabel, period, delivered, collected, entries.length);

      result.innerHTML = '<h2>Reporte de movimientos</h2>' + reportOwner() +
        '<p>' + esc(personLabel) + ' · ' + esc(loanLabel) + '</p>' +
        '<p>' + (f.from || f.to ? dateText(period) : esc(period)) + '</p>' +
        '<article class="reportSummaryGrid">' +
        '<div><span>Entregado</span>' + amountText(delivered) + '</div>' +
        '<div><span>Cobrado</span>' + amountText(collected) + '</div>' +
        '<div><span>Flujo neto</span><strong class="amount">' + (net >= 0 ? '+' : '−') + bs(Math.abs(net)) + '</strong></div>' +
        '</article>' +
        (entries.length
          ? '<div class="toolbarRow printAction">' +
            '<button type="button" class="primary" onclick="Android.printReport()">Guardar PDF o imprimir</button>' +
            (typeof Android.shareText === 'function' ? '<button type="button" id="shareReportBtn">Compartir resumen</button>' : '') +
            '</div>'
          : '<p>Sin movimientos para estos filtros.</p>') +
        entries.map(({ loan, rental, event, date, voided }) => {
          if (rental) {
            const incoming = ['Cobro alquiler', 'Abono parcial'].includes(event.kind);
            const reference = (rental.history || []).find(e => e.id === event.movement);
            return '<article class="movement ' + (incoming ? 'incoming' : '') + '">' +
              '<small>' + dateText(date) + ' · ' + esc(rental.tenant?.name || 'Inquilino') + ' · Alquiler' + (rental.tenant?.unit ? ' (' + esc(rental.tenant.unit) + ')' : '') + '</small>' +
              '<p><b>' + esc(incoming ? '↙ ' + event.kind.toUpperCase() : event.kind) + '</b> ' + (event.amount != null ? amountText(event.amount) : '') + (voided ? ' · Anulado' : '') + '</p>' +
              (reference ? '<p>Movimiento relacionado: ' + esc(reference.kind) + ' · ' + dateText(movementDate(reference.time)) + '</p>' : '') +
              (event.note ? '<p>' + esc(event.note) + '</p>' : '') +
              '</article>';
          }
          const ordinal = state.loans.filter(l => l.client === loan.client).findIndex(l => l.id === loan.id) + 1;
          const incoming = ['Cobro', 'Liquidación'].includes(event.kind);
          const kind = event.kind === 'Entrega' ? '↗ ENTREGA' : incoming ? '↙ COBRO' + (event.kind === 'Liquidación' ? ' · Liquidación' : '') : event.kind;
          const reference = loan.history.find(e => e.id === event.movement);
          return '<article class="movement ' + (incoming ? 'incoming' : event.kind === 'Entrega' ? 'outgoing' : '') + '">' +
            '<small>' + dateText(date) + ' · ' + esc(client(loan).name) + ' · Préstamo ' + ordinal + '</small>' +
            '<p><b>' + esc(kind) + '</b> ' + (event.amount != null ? amountText(event.amount) : '') + (voided ? ' · Anulado' : '') + '</p>' +
            (reference ? '<p>Movimiento relacionado: ' + esc(reference.kind) + ' · ' + dateText(movementDate(reference.time)) + '</p>' : '') +
            (event.note ? '<p>' + esc(event.note) + '</p>' : '') + historyDetails(event).replace('<details>', '<details open>') +
            '</article>';
        }).join('');

      const shareBtn = document.getElementById('shareReportBtn');
      if (shareBtn) shareBtn.onclick = () => Android.shareText('Reporte de movimientos', sharePayload);
      document.getElementById('reportError').textContent = '';
      result.scrollIntoView({ block: 'start' });
    } catch (err) {
      result.innerHTML = '';
      document.getElementById('reportError').textContent = err.message;
    }
  };
}

if (typeof module !== 'undefined') module.exports = { reportEntries };
