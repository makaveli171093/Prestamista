'use strict';
(function () {
  if (typeof window === 'undefined' || typeof window.Android !== 'undefined') return;
  const handler = window.webkit?.messageHandlers?.prestamos;
  const boot = window.__PRESTAMOS_IOS_BOOT__;
  if (!handler || !boot) return;

  let cachedLedger = typeof boot.ledger === 'string' ? boot.ledger : '{"clients":[],"loans":[]}';
  let setupDone = !!boot.initialSetupDone;
  let pinConfigured = !!boot.hasPin;

  function post(action, payload) {
    try {
      handler.postMessage({ action, ...(payload || {}) });
      return true;
    } catch {
      return false;
    }
  }

  window.__iosSetPinConfigured = function (flag) {
    pinConfigured = !!flag;
  };

  window.Android = {
    isIOS: true,
    read() {
      return cachedLedger;
    },
    save(data) {
      cachedLedger = String(data);
      return post('save', { data: cachedLedger });
    },
    initialSetupDone() {
      return setupDone;
    },
    finishInitialSetup() {
      setupDone = true;
      return post('finishInitialSetup');
    },
    hasAccessPin() {
      return pinConfigured;
    },
    configurePin() {
      post('configurePin');
    },
    setTheme(theme) {
      post('setTheme', { theme: String(theme || 'auto') });
    },
    setAllowScreenshots(allow) {
      post('setAllowScreenshots', { allow: !!allow });
    },
    attach(loanId, eventId) {
      post('attach', { loanId: String(loanId), eventId: String(eventId) });
    },
    photo(name) {
      post('photo', { name: String(name || '') });
    },
    printReport() {
      post('printReport');
    },
    shareText(title, text) {
      post('shareText', { title: String(title || 'Mis préstamos'), text: String(text || '') });
    },
    copyText(label, text) {
      post('copyText', { label: String(label || 'Texto'), text: String(text || '') });
    },
    exportCopy() {
      post('exportCopy');
    },
    importCopy() {
      post('importCopy');
    },
    status() {
      return 'En iPhone/iPad usa Copia portátil (.zip) en Archivos o iCloud Drive.';
    },
    connect() {
      post('exportCopy');
    },
    backup() {
      post('exportCopy');
    },
    restore() {
      post('importCopy');
    }
  };
})();
