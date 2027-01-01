'use strict';

const profileTones = ['Arena', 'Café', 'Pizarra'];

function profileTone(value) {
  return profileTones.includes(value) ? value : 'Arena';
}

function initials(name) {
  const words = name.trim().split(/\s+/);
  return [words[0], ...(words.length > 1 ? words.slice(-1) : [])]
    .map(word => Array.from(word)[0]).join('').toLocaleUpperCase('es');
}

function refreshOwnerBadge() {
  const badge = document.getElementById('ownerShortcut');
  if (!badge) return;
  const p = state.profile;
  badge.hidden = !p?.name;
  if (badge.hidden) return;
  badge.textContent = initials(p.name);
  badge.dataset.tone = profileTone(p.tone);
}

function reportOwner() {
  const p = state.profile;
  return p?.name && p.showOnReport
    ? '<p class="reportOwner">Emitido por <strong>' + esc(p.name) + '</strong>' + (p.business ? ' · ' + esc(p.business) : '') + '</p>'
    : '';
}

function showProfile() {
  if (typeof tab === 'function') tab('profile');
  const p = state.profile;
  if (!p?.name) { profileForm(); return; }
  const remEnabled = p.remindersEnabled !== false;
  const remHour = Number.isInteger(p.reminderHour) ? p.reminderHour : 8;
  const hasReminderBridge = typeof Android !== 'undefined' && typeof Android.testReminder === 'function';
  view.innerHTML = '<h2>Mi perfil</h2><article class="profileCard"><span class="ownerBadge" data-tone="' +
    esc(profileTone(p.tone)) + '">' + esc(initials(p.name)) + '</span><div><strong>' + esc(p.name) + '</strong>' +
    (p.business ? '<p>' + esc(p.business) + '</p>' : '') +
    (p.phone ? '<p>' + esc(p.phone) + '</p>' : '') +
    '<p class="metaMuted">' + (p.showOnReport ? 'Visible en reportes' : 'Oculto en reportes') +
    ' · ' + (p.allowScreenshots ? 'Capturas permitidas' : 'Capturas bloqueadas') + '</p>' +
    '<p class="metaMuted">' + (remEnabled ? 'Recordatorios activos (' + String(remHour).padStart(2, '0') + ':00 · mismo día y 1 día antes)' : 'Notificaciones de cobro pausadas') + '</p>' +
    '</div></article>' +
    '<div class="toolbarRow">' + button('Editar perfil', 'profileForm()', 'primary') +
    (hasReminderBridge ? button('Probar notificación', 'Android.testReminder()') + button('Revisar cobros ahora', 'Android.checkReminders?.();showToast?.("Recordatorios actualizados.")') : '') +
    '</div>' +
    (typeof devCreditHtml === 'function' ? devCreditHtml() : '');
}

function profileForm(firstRun = false) {
  if (typeof tab === 'function' && !firstRun) tab('profile');
  const p = state.profile || {};
  const remEnabled = p.remindersEnabled !== false;
  const remHour = Number.isInteger(p.reminderHour) ? p.reminderHour : 8;
  const hourOptions = Array.from({ length: 16 }, (_, idx) => {
    const h = idx + 6;
    return '<option value="' + h + '"' + (h === remHour ? ' selected' : '') + '>' + String(h).padStart(2, '0') + ':00</option>';
  }).join('');
  view.innerHTML = '<h2>' + (firstRun ? 'Configura tu perfil' : p.name ? 'Editar perfil' : 'Crear mi perfil') + '</h2>' +
    '<form id="ownerForm">' +
    '<input type="hidden" name="remindersSubmitted" value="1">' +
    field('name', 'Tu nombre', 'text', p.name) +
    field('business', 'Nombre del negocio (opcional)', 'text', p.business) +
    field('phone', 'Teléfono (opcional)', 'tel', p.phone) +
    '<label>Color de tus iniciales<select name="tone">' + profileTones.map(t =>
      '<option' + (profileTone(p.tone) === t ? ' selected' : '') + '>' + t + '</option>'
    ).join('') + '</select></label>' +
    '<label class="receiptChoice"><input type="checkbox" name="showOnReport"' + (p.showOnReport ? ' checked' : '') +
    '> Incluir mi nombre y negocio en los reportes</label>' +
    '<label class="receiptChoice"><input type="checkbox" name="allowScreenshots"' + (p.allowScreenshots ? ' checked' : '') +
    '> Permitir capturas de pantalla</label>' +
    '<label class="receiptChoice"><input type="checkbox" name="remindersEnabled"' + (remEnabled ? ' checked' : '') +
    '> Notificar cobros (el mismo día y un día antes)</label>' +
    '<label>Hora del recordatorio diario<select name="reminderHour">' + hourOptions + '</select></label>' +
    '<p id="ownerError" role="alert"></p>' +
    '<div class="toolbarRow"><button type="submit" class="primary">Guardar perfil</button> ' +
    '<button type="button" onclick="' + (firstRun ? 'initialPinStep()' : p.name ? 'showProfile()' : 'agenda()') + '">' +
    (firstRun ? 'Ahora no' : 'Cancelar') + '</button></div></form>';

  const ownerForm = document.getElementById('ownerForm');
  for (const k of ['name', 'business', 'phone']) if (ownerForm.elements?.[k]) ownerForm.elements[k].maxLength = k === 'phone' ? 40 : 80;
  ownerForm.onsubmit = e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(ownerForm));
    try {
      storeOwner(data);
      refreshOwnerBadge();
      if (firstRun) initialPinStep();
      else {
        showProfile();
        if (typeof showToast === 'function') showToast('Perfil guardado.');
      }
    } catch (err) {
      document.getElementById('ownerError').textContent = err.message;
    }
  };
}

function storeOwner(data) {
  const name = data.name.trim();
  if (!name) throw Error('Escribe tu nombre para guardar el perfil.');
  const remEnabled = data.remindersSubmitted ? data.remindersEnabled === 'on' : (state.profile?.remindersEnabled !== false);
  const parsedHour = Number(data.reminderHour);
  const remHour = Number.isInteger(parsedHour) && parsedHour >= 0 && parsedHour <= 23 ? parsedHour : (state.profile?.reminderHour ?? 8);
  state.profile = {
    name,
    business: data.business.trim(),
    phone: data.phone.trim(),
    tone: profileTone(data.tone),
    showOnReport: data.showOnReport === 'on',
    allowScreenshots: data.allowScreenshots === 'on',
    remindersEnabled: remEnabled,
    reminderHour: remHour
  };
  save();
  if (typeof Android !== 'undefined' && typeof Android.setAllowScreenshots === 'function') {
    Android.setAllowScreenshots(state.profile.allowScreenshots);
  }
  if (typeof Android !== 'undefined' && typeof Android.setReminderConfig === 'function') {
    Android.setReminderConfig(remEnabled, remHour);
  }
}

refreshOwnerBadge();

let initialSetupActive = false;
function finishSetup() {
  if (!Android.finishInitialSetup()) {
    view.innerHTML = '<h2>Configuración inicial</h2><p>No se pudo guardar. Vuelve a intentarlo.</p>' + button('Reintentar', 'finishSetup()');
    return;
  }
  initialSetupActive = false;
  document.body.classList.remove('firstRun');
  agenda();
}

function initialPinStep() {
  if (Android.hasAccessPin()) { finishSetup(); return; }
  view.innerHTML = '<h2>PIN de acceso</h2><p>Elige cuatro dígitos para abrir Mis préstamos. También puedes configurarlo después desde el menú.</p>' +
    '<div class="toolbarRow">' + button('Crear PIN', 'Android.configurePin()', 'primary') + button('Ahora no', 'finishSetup()') + '</div>';
}

function pinSetupSaved() { if (initialSetupActive) finishSetup(); }

function beginInitialSetup() {
  if (Android.initialSetupDone()) return;
  initialSetupActive = true;
  document.body.classList.add('firstRun');
  if (state.profile?.name) initialPinStep();
  else profileForm(true);
}

if (typeof Android !== 'undefined') beginInitialSetup();
