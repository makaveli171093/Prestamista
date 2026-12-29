'use strict';
(function () {
  if (typeof window === 'undefined' || typeof window.Android !== 'undefined') return;

  const LEDGER_KEY = 'prestamos_ledger_v1';
  const PIN_KEY = 'prestamos_pin_v1';
  const SETUP_KEY = 'prestamos_setup_done_v1';
  const THEME_KEY = 'prestamos_theme_v1';
  const DB_NAME = 'prestamos_web_db';
  const PHOTO_STORE = 'photos';

  // Apply saved theme early before lock screen paints
  try {
    const savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme === 'light' || savedTheme === 'dark') {
      document.documentElement.dataset.theme = savedTheme;
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.content = savedTheme;
    }
  } catch {}

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(Error('IndexedDB no disponible.'));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(PHOTO_STORE)) {
          req.result.createObjectStore(PHOTO_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || Error('Error al abrir almacenamiento de fotos.'));
    });
  }

  async function savePhoto(name, uint8) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, 'readwrite');
      tx.objectStore(PHOTO_STORE).put(uint8, name);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function loadPhoto(name) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, 'readonly');
      const req = tx.objectStore(PHOTO_STORE).get(name);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  function toHex(bytes) {
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }

  async function sha256Fallback(str) {
    // Pure JS fallback only used on insecure HTTP origins without crypto.subtle
    let h1 = 0x6a09e667, h2 = 0xbb67ae85;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761) >>> 0;
      h2 = Math.imul(h2 ^ (c + i), 2246822519) >>> 0;
    }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }

  async function derivePin(pin, saltHex) {
    const enc = new TextEncoder();
    if (window.crypto?.subtle) {
      const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: enc.encode(saltHex), iterations: 120000, hash: 'SHA-256' },
        key,
        256
      );
      return toHex(new Uint8Array(bits));
    }
    let acc = saltHex + ':' + pin;
    for (let i = 0; i < 4000; i++) acc = await sha256Fallback(acc + ':' + i);
    return acc;
  }

  function getPinRecord() {
    try { return JSON.parse(localStorage.getItem(PIN_KEY) || 'null'); } catch { return null; }
  }

  function setAppInert(locked) {
    for (const sel of ['header', 'main', 'nav']) {
      const el = document.querySelector(sel);
      if (el) el.inert = locked;
    }
  }

  function toastNotice(msg, actionLabel = '', actionFn = '') {
    if (typeof window.showToast === 'function') window.showToast(msg, actionLabel, actionFn);
    else alert(msg);
  }

  function ensureLockOverlay() {
    let overlay = document.getElementById('webLockScreen');
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'webLockScreen';
    overlay.className = 'webLockScreen';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'webLockTitle');
    document.body.appendChild(overlay);
    return overlay;
  }

  async function showPinScreen(mode = 'unlock') {
    const overlay = ensureLockOverlay();
    setAppInert(true);
    overlay.hidden = false;
    const isSetup = mode === 'setup' || !getPinRecord();
    let firstDraft = null;

    function render(stepTitle, subtitle, errorText = '') {
      overlay.innerHTML =
        '<div class="webLockCard">' +
        '<div class="webLockBrand"><img src="dolar.png" alt="" class="dollarLogo"><span>Mis préstamos</span></div>' +
        '<h2 id="webLockTitle">' + stepTitle + '</h2>' +
        '<p class="metaMuted">' + subtitle + '</p>' +
        '<form id="webLockForm">' +
        '<input id="webPinInput" type="password" inputmode="numeric" maxlength="4" pattern="\\d{4}" autocomplete="off" placeholder="4 dígitos" autofocus>' +
        '<p class="webLockError" role="alert">' + errorText + '</p>' +
        '<div class="toolbarRow">' +
        (mode === 'change' ? '<button type="button" id="webLockCancel">Cancelar</button>' : '') +
        '<button type="submit" class="primary">Continuar</button></div>' +
        '</form></div>' +
        '<div class="devCredit" aria-label="Desarrollado por HelpTech_LP">' +
        '<span>Desarrollado por:</span>' +
        '<img src="helptech_lp.png" alt="HelpTech_LP" class="devLogo devLogoLight">' +
        '<img src="helptech_lp_dark.png" alt="HelpTech_LP" class="devLogo devLogoDark">' +
        '</div>';

      const formEl = document.getElementById('webLockForm');
      const inputEl = document.getElementById('webPinInput');
      const cancelBtn = document.getElementById('webLockCancel');
      if (cancelBtn) {
        cancelBtn.onclick = () => {
          overlay.hidden = true;
          setAppInert(false);
        };
      }
      setTimeout(() => inputEl?.focus(), 30);

      formEl.onsubmit = async e => {
        e.preventDefault();
        const val = (inputEl.value || '').trim();
        if (!/^\d{4}$/.test(val)) {
          render(stepTitle, subtitle, 'Ingrese cuatro dígitos.');
          return;
        }
        const rec = getPinRecord();
        if (mode === 'verify-current') {
          if (Date.now() < (rec?.wait || 0)) {
            render(stepTitle, subtitle, 'Espere un minuto antes de volver a intentar.');
            return;
          }
          const hash = await derivePin(val, rec.salt);
          if (hash !== rec.hash) {
            const tries = (rec.tries || 0) + 1;
            rec.tries = tries % 5;
            rec.wait = tries % 5 === 0 ? Date.now() + 60000 : 0;
            localStorage.setItem(PIN_KEY, JSON.stringify(rec));
            render(stepTitle, subtitle, 'PIN incorrecto.');
            return;
          }
          mode = 'change';
          firstDraft = null;
          render('Nuevo PIN de acceso', 'Elige cuatro dígitos para proteger tus préstamos.');
          return;
        }

        if (isSetup || mode === 'change') {
          if (!firstDraft) {
            firstDraft = val;
            render('Repita el nuevo PIN', 'Confirma los cuatro dígitos elegidos.');
            return;
          }
          if (val !== firstDraft) {
            firstDraft = null;
            render(isSetup ? 'Configurar PIN de acceso' : 'Nuevo PIN de acceso', 'Los PIN no coinciden. Inténtalo de nuevo.', 'Los PIN no coinciden.');
            return;
          }
          const saltArr = new Uint8Array(16);
          if (window.crypto?.getRandomValues) crypto.getRandomValues(saltArr);
          else for (let i = 0; i < 16; i++) saltArr[i] = Math.floor(Math.random() * 256);
          const salt = toHex(saltArr);
          const hash = await derivePin(val, salt);
          localStorage.setItem(PIN_KEY, JSON.stringify({ salt, hash, tries: 0, wait: 0 }));
          overlay.hidden = true;
          setAppInert(false);
          toastNotice('PIN guardado.');
          window.pinSetupSaved?.();
          return;
        }

        // Normal unlock
        if (Date.now() < (rec?.wait || 0)) {
          render(stepTitle, subtitle, 'Espere un minuto antes de volver a intentar.');
          return;
        }
        const hash = await derivePin(val, rec.salt);
        if (hash !== rec.hash) {
          const tries = (rec.tries || 0) + 1;
          rec.tries = tries % 5;
          rec.wait = tries % 5 === 0 ? Date.now() + 60000 : 0;
          localStorage.setItem(PIN_KEY, JSON.stringify(rec));
          render(stepTitle, subtitle, 'PIN incorrecto.');
          return;
        }
        rec.tries = 0;
        rec.wait = 0;
        localStorage.setItem(PIN_KEY, JSON.stringify(rec));
        overlay.hidden = true;
        setAppInert(false);
      };
    }

    if (isSetup) {
      render('Configurar PIN de acceso', 'Primer inicio en este navegador: crea un PIN de 4 dígitos para abrir Mis préstamos.');
    } else if (mode === 'verify-current') {
      render('PIN actual', 'Ingresa tu PIN actual para cambiarlo.');
    } else {
      render('PIN de Mis préstamos', 'Ingresa tu PIN de 4 dígitos para continuar.');
    }
  }

  function resizeToJpeg(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const ratio = Math.min(1, 1920 / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * ratio));
          const h = Math.max(1, Math.round(img.height * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          canvas.toBlob(blob => {
            URL.revokeObjectURL(url);
            if (!blob) return reject(Error('No se pudo comprimir la imagen.'));
            blob.arrayBuffer().then(ab => resolve(new Uint8Array(ab)), reject);
          }, 'image/jpeg', 0.85);
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(Error('Imagen no válida.')); };
      img.src = url;
    });
  }

  function downloadBytes(filename, bytes, mime) {
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function checkImportedNode(node, key) {
    if (node && typeof node === 'object') {
      if (Array.isArray(node)) node.forEach(item => checkImportedNode(item, key));
      else for (const k of Object.keys(node)) checkImportedNode(node[k], k);
    } else if (['id', 'client', 'movement'].includes(key) && !/^[a-zA-Z0-9-]{1,100}$/.test(String(node))) {
      throw Error('Identificador inválido en la copia.');
    } else if (key === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(String(node))) {
      throw Error('Fecha inválida en la copia.');
    }
  }

  window.Android = {
    isWeb: true,
    read() {
      return localStorage.getItem(LEDGER_KEY) || '{"clients":[],"loans":[]}';
    },
    save(data) {
      try {
        localStorage.setItem(LEDGER_KEY, data);
        return true;
      } catch {
        return false;
      }
    },
    initialSetupDone() {
      return localStorage.getItem(SETUP_KEY) === '1';
    },
    finishInitialSetup() {
      try {
        localStorage.setItem(SETUP_KEY, '1');
        return true;
      } catch {
        return false;
      }
    },
    hasAccessPin() {
      return !!getPinRecord();
    },
    configurePin() {
      showPinScreen(getPinRecord() ? 'verify-current' : 'setup');
    },
    setTheme(theme) {
      try {
        if (theme === 'light' || theme === 'dark') localStorage.setItem(THEME_KEY, theme);
        else localStorage.removeItem(THEME_KEY);
      } catch {}
    },
    setAllowScreenshots() {},
    attach(loanId, eventId) {
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = 'image/*';
      picker.onchange = async () => {
        const file = picker.files?.[0];
        if (!file) return;
        try {
          const bytes = await resizeToJpeg(file);
          const name = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)) + '.jpg';
          await savePhoto(name, bytes);
          window.attached?.(loanId, eventId, name);
        } catch (err) {
          toastNotice(err.message || 'No se pudo guardar la imagen.');
        }
      };
      picker.click();
    },
    async photo(name) {
      if (!/^[a-f0-9-]+\.jpg$/.test(String(name || ''))) return;
      const bytes = await loadPhoto(name);
      if (!bytes) {
        toastNotice('El comprobante no se encuentra en este navegador.');
        return;
      }
      const blob = new Blob([bytes], { type: 'image/jpeg' });
      const url = URL.createObjectURL(blob);
      let viewer = document.getElementById('webPhotoDialog');
      if (!viewer) {
        viewer = document.createElement('dialog');
        viewer.id = 'webPhotoDialog';
        viewer.className = 'sheetDialog';
        viewer.setAttribute('closedby', 'any');
        document.body.appendChild(viewer);
      }
      viewer.innerHTML =
        '<div class="sheetHandle" aria-hidden="true"></div>' +
        '<div class="sheetHeader"><h2>Comprobante</h2><button type="button" class="iconBtn sheetClose" aria-label="Cerrar" id="closePhotoBtn">✕</button></div>' +
        '<img id="webPhotoImg" alt="Comprobante de movimiento" class="receiptPreviewImg">' +
        '<footer><button type="button" id="dlPhotoBtn">Descargar</button><button type="button" class="primary" id="okPhotoBtn">Cerrar</button></footer>';
      document.getElementById('webPhotoImg').src = url;
      const cleanup = () => { viewer.close(); URL.revokeObjectURL(url); };
      document.getElementById('closePhotoBtn').onclick = cleanup;
      document.getElementById('okPhotoBtn').onclick = cleanup;
      document.getElementById('dlPhotoBtn').onclick = () => downloadBytes(name, bytes, 'image/jpeg');
      viewer.showModal();
    },
    printReport() {
      window.print();
    },
    async shareText(titleText, text) {
      if (!text) return;
      if (navigator.share) {
        try { await navigator.share({ title: titleText || 'Mis préstamos', text }); return; } catch {}
      }
      try {
        await navigator.clipboard.writeText(text);
        toastNotice('Resumen copiado al portapapeles.');
      } catch {
        toastNotice('No se pudo compartir desde este navegador.');
      }
    },
    async copyText(label, text) {
      try {
        await navigator.clipboard.writeText(text);
        toastNotice((label || 'Texto') + ' copiado al portapapeles.');
      } catch {}
    },
    async exportCopy() {
      try {
        const raw = this.read();
        const data = JSON.parse(raw);
        const enc = new TextEncoder();
        const entries = [{ name: 'prestamos-v1.json', data: enc.encode(raw) }];
        const seen = new Set();
        for (const loan of data.loans || []) {
          for (const item of loan.history || []) {
            if (!item.photo || seen.has(item.photo)) continue;
            seen.add(item.photo);
            const photoBytes = await loadPhoto(item.photo);
            if (photoBytes) entries.push({ name: item.photo, data: photoBytes });
          }
        }
        const zipBytes = window.WebZip.createZip(entries);
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const stamp = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
        downloadBytes('Mis-prestamos-' + stamp + '.zip', zipBytes, 'application/zip');
        toastNotice('Copia portátil (.zip) descargada.');
      } catch (err) {
        toastNotice('No se pudo exportar: ' + err.message);
      }
    },
    importCopy() {
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = '.zip,application/zip';
      picker.onchange = async () => {
        const file = picker.files?.[0];
        if (!file) return;
        try {
          const map = await window.WebZip.parseZip(await file.arrayBuffer());
          const jsonBytes = map.get('prestamos-v1.json');
          if (!jsonBytes) throw Error('Formato de copia desconocido.');
          const data = JSON.parse(new TextDecoder().decode(jsonBytes));
          checkImportedNode(data, '');
          const clients = new Set((data.clients || []).map(c => {
            if (!c.name || !c.id) throw Error('Cliente inválido.');
            return c.id;
          }));
          for (const l of data.loans || []) {
            if (!l.id || !clients.has(l.client)) throw Error('Cliente ausente en la copia.');
            if (!Array.isArray(l.rows) || !Array.isArray(l.history)) throw Error('Estructura de préstamo inválida.');
          }
          if (!confirm('Esta copia reemplazará los préstamos y movimientos actuales en este navegador. ¿Continuar?')) return;
          for (const l of data.loans || []) {
            for (const h of l.history || []) {
              if (!h.photo) continue;
              if (!/^[a-f0-9-]{1,64}\.jpg$/.test(h.photo)) throw Error('Comprobante inválido.');
              const photoBytes = map.get(h.photo);
              if (photoBytes) await savePhoto(h.photo, photoBytes);
            }
          }
          localStorage.setItem(LEDGER_KEY, JSON.stringify(data));
          window.location.reload();
        } catch (err) {
          toastNotice('No se pudo restaurar: ' + err.message);
        }
      };
      picker.click();
    },
    status() { return 'Modo Web: usa Copia portátil (.zip) para sincronizar con Android o guardar en Drive.'; },
    connect() { toastNotice('En la versión Web usa Copia portátil (.zip) para guardar en Drive o PC.'); },
    backup() { this.exportCopy(); },
    restore() { this.importCopy(); }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => showPinScreen());
  } else {
    showPinScreen();
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
