# Versión Web / PWA (`web/pwa-app`)

Adaptación completa de **Mis préstamos** para ejecutarse en navegadores de escritorio y móviles (instalable como **Progressive Web App** y funcional 100 % sin conexión), compartiendo el mismo código fuente de interfaz y lógica financiera (`app/src/main/assets/`) que la aplicación Android.

---

## Cómo ejecutarla o desplegarla

### 1. Probar localmente (sin dependencias externas)

Requiere Node.js:

```powershell
node web/server.mjs
```

Abre en tu navegador: `http://localhost:4173`

### 2. Generar carpeta estática lista para publicar (`dist-web/`)

```powershell
node web/build-web.mjs
```

El directorio `dist-web/` contiene únicamente los archivos estáticos necesarios (`index.html`, `style.css`, JS, iconos y `sw.js`) para subir directamente a **Vercel**, **Netlify**, **GitHub Pages**, **Cloudflare Pages** o cualquier servidor web.

---

## Arquitectura Web vs. Android

El núcleo de negocio (`ledger.js`, `app.js`, `report.js`, `profile.js`) no se duplica. Cuando la página se abre en un navegador (`typeof window.Android === 'undefined'`), [web-bridge.js](../app/src/main/assets/web-bridge.js) crea automáticamente el puente `window.Android`:

| Capacidad | En Android nativo | En Web / PWA |
| --- | --- | --- |
| **Base de datos** | `ledger.json` (`AtomicFile`) | `localStorage` (`prestamos_ledger_v1`) |
| **Comprobantes (.jpg)** | Archivos privados + `FileProvider` | `IndexedDB` (`prestamos_web_db`) con compresión `<canvas>` máx. 1920 px |
| **Bloqueo por PIN** | `PinAccess.java` (`PBKDF2WithHmacSHA256`) | `#webLockScreen` con `Web Crypto PBKDF2` (y fallback seguro para HTTP local) + `inert` sobre el DOM |
| **Respaldo `.zip`** | `PortableCopy.java` (`ZipOutputStream`) | `web-zip.js` (genera STORE y lee STORE/DEFLATE), 100 % compatible entre Web y Android |
| **Impresión / PDF** | `PrintManager` | `window.print()` con estilos `@media print` |
| **Compartir** | `Intent.ACTION_SEND` | `navigator.share()` con respaldo automático al portapapeles |
| **Offline / Instalación** | APK nativo | `manifest.webmanifest` + Service Worker (`sw.js`) |

---

## Intercambio de datos entre Android y Web

Los respaldos `.zip` son bidireccionales:
- Puedes exportar en Android (*Respaldo → Guardar copia fuera del celular*) y restaurar ese `.zip` en la Web (*Respaldo → Restaurar desde archivo (.zip)*), conservando clientes, préstamos, historial y fotos de comprobantes.
- Igualmente puedes exportar desde la Web y restaurar en Android.
