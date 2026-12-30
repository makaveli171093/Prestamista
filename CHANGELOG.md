# Historial de cambios (Changelog)

## [2.3.0-ios] — 2026-12-30

### Adaptación nativa a iOS (`ios/swift-app`)
- **Proyecto Xcode completo** ([ios/MisPrestamos/](ios/MisPrestamos/MisPrestamos.xcodeproj/project.pbxproj)) para iOS 15.0+ en Swift sin dependencias externas.
- **Puente `WKWebView`** ([ios-bridge.js](app/src/main/assets/ios-bridge.js)): Provee `window.Android` en iOS mediante `WKUserScript` inicial y `WKScriptMessageHandler`.
- **Seguridad iOS** ([PinAccess.swift](ios/MisPrestamos/MisPrestamos/PinAccess.swift), [LedgerStore.swift](ios/MisPrestamos/MisPrestamos/LedgerStore.swift)): PIN de 4 dígitos (`PBKDF2-SHA256`, 120,000 iteraciones) almacenado en **Keychain**, recuperación con Face ID / Touch ID (`LocalAuthentication`), archivos con protección `completeUnlessOpen` y contenedor seguro contra capturas configurable desde *Mi perfil*.
- **Respaldo `.zip` compatible con Android** ([ZipBackup.swift](ios/MisPrestamos/MisPrestamos/ZipBackup.swift)): Exportación e importación en **Archivos / iCloud Drive** (`UIDocumentPickerViewController`) con soporte STORE y DEFLATE (`Compression`).
- **Sincronización, pruebas y CI**: Script [ios/sync-assets.mjs](ios/sync-assets.mjs), suite [test/ios.test.cjs](test/ios.test.cjs), documentación [docs/IOS_APP.md](docs/IOS_APP.md) y workflow [.github/workflows/ios-build.yml](.github/workflows/ios-build.yml).

## [2.1.0] — 2026-12-29

### Capturas de pantalla, fusión del logotipo y guía OAuth (`Main.java`, `profile.js`, `app.js`, `style.css`)
- **Capturas de pantalla configurables en *Mi perfil***: Nueva opción `Permitir capturas de pantalla` (`allowScreenshots`, desactivada por defecto) que activa o limpia `FLAG_SECURE` en tiempo real mediante `Bridge.setAllowScreenshots()`.
- **Logotipo `HelpTech_LP` sin recuadro en ambos temas**: Eliminada la píldora blanca y generada la variante transparente `helptech_lp_dark.png` para modo oscuro, integrándose directamente sobre `#FBF8F3` y `#171615`.
- **Asistente y diagnóstico OAuth de Google Drive**: `Main.java` informa el código real de error `ApiException` (ej. código `10`) y la pantalla *Respaldo* muestra el paquete y `SHA-1` real del certificado con botón **Copiar SHA-1**.

### Menú de opciones y tema Claro / Oscuro (`index.html`, `style.css`, `app.js`, `Main.java`)
- **Cierre automático del menú `⋮`**: Ahora se cierra al tocar fuera del menú (`pointerdown`), presionar `Escape`/botón Atrás, abrir un modal o navegar entre pantallas (`tab()`).
- **Selector de Modo claro / Modo oscuro**: Agregado dentro del menú `⋮` (`toggleTheme()`), sincronizado con `<meta name="color-scheme">`, CSS `:root[data-theme]`, persistencia en `ledger.json` y pantalla nativa de inicio (`Bridge.setTheme()`).

### Marca del desarrollador (`Main.java`, `app.js`, `profile.js`, `style.css`)
- **Logo `HelpTech_LP`** optimizado y recortado sin márgenes sobrantes (`res/drawable-nodpi/helptech_lp.png` y `assets/helptech_lp.png`).
- **Pantalla nativa de inicio y desbloqueo**: Fondo con identidad *Arena*, ícono de la app arriba y bloque inferior centrado no invasivo `"Desarrollado por:"` con el logotipo legible sobre píldora blanca.
- **Pie discreto en la interfaz**: Integrado al final de *Agenda*, *Mi perfil* y *Respaldo* sin interferir con la navegación ni con reportes PDF.

### Acceso y primer inicio (`Main.java`, `PinAccess.java`)
- **Acceso directo solo con el PIN de la app**: Se eliminó el prompt obligatorio del bloqueo del celular (`BiometricPrompt`) al abrir/reanudar la aplicación; ahora solicita únicamente el PIN de 4 dígitos propio de *Mis préstamos*.
- **Configuración inicial obligatoria del PIN**: En la primera instalación (cuando aún no existe un PIN guardado), `PinAccess.openWithAppPin()` solicita configurar y confirmar el PIN de acceso de inmediato antes de abrir la cartera.
- **Recuperación de PIN bajo demanda**: `BiometricPrompt` se conserva exclusivamente para verificar al propietario si pulsa *"Olvidé mi PIN"*.
- **Seguridad en ventana de gracia**: `lastStoppedAt` solo se registra cuando la app estaba desbloqueada, impidiendo que un intento cancelado de recuperación reutilice la ventana de 20 s.

## [2.0.0] — 2026-12-28

### Seguridad y capa nativa Android (`java/bo/prestamos/local/`)
- **Eliminación de código de recuperación fijo (`"2910"`)** en `PinAccess.java`; la recuperación de PIN ahora exige confirmación biométrica/credencial del dispositivo (`BiometricPrompt`).
- **Navegación nativa con botón Atrás** en `Main.java` (`OnBackInvokedCallback` para API 33+ y `onBackPressed()` para API 30–32) conectada a `handleBack()` en JS con confirmación al salir desde la pantalla raíz.
- **Continuidad al usar cámara, galería o selector de archivos**: Se agregó `awaitingActivityResult` y una ventana de gracia de 20 s (`GRACE_MS`) para evitar el doble bloqueo biométrico+PIN tras adjuntar fotos o cambiar momentáneamente a otra app.
- **Contactos y compartición segura**: Se habilitó la apertura externa exclusiva de esquemas `tel:` y `https://wa.me/`, además de `Bridge.shareText()` para compartir resúmenes en texto plano.
- **Resiliencia en respaldos (`Cloud.java` y `PortableCopy.java`)**:
  - Tolerancia ante comprobantes locales ausentes durante exportación/subida (evita bucles infinitos de reintento en `WorkManager` e informa la cantidad faltante).
  - Validación de esquema y rollback de archivos importados durante la restauración desde Google Drive.

### Lógica financiera y flujos de usuario (`assets/ledger.js`, `app.js`, `report.js`, `profile.js`)
- **`ledger.js`**: Agregadas funciones puras `previewPay()`, `portfolioSummary()` y `daysBetween()` para desglose previo de cobros y métricas de cartera en centavos exactos.
- **Agenda**: Hero con desglose de *Capital*, *Interés* y *Vencido*; tarjetas con días de mora, número de cuota y botón directo **Cobrar**.
- **Cobro interactivo**: Reemplazado el formulario estático por chips rápidos (*Cuota exacta*, *Solo interés*) y desglose en tiempo real de aplicación a interés, capital, saldo restante y cuotas futuras afectadas por excedentes.
- **Creación y replanificación de préstamos**: Concepto/garantía opcional (`concept`), sustitución de `window.confirm()` nativo por vista previa viva del cronograma y contador en vivo de capital cuadrado/faltante en planes manuales.
- **Gestión de clientes**: Edición de datos, eliminación segura cuando no hay préstamos asociados, filtro segmentado (*Todos* / *Con deuda* / *Saldados*), ordenamiento priorizando clientes en mora, y botones directos de *Llamar* y *WhatsApp*.
- **Detalle y auditoría**: Barra de progreso de capital recuperado, soporte de anulación para `Cambio de acuerdo`, opción de eliminar un préstamo creado por error sin cobros (`removeWrongLoan()`), y resumen compartible.
- **Reportes**: Tarjeta resumen de *Entregado*, *Cobrado* y *Flujo neto* + botón *Compartir resumen*.

### Diseño e interacciones (`index.html`, `style.css`, referencias `open-ui`)
- **Bottom Sheet nativo** sobre `<dialog closedby="any">` con asa superior, transiciones `@starting-style` + `allow-discrete` + `overlay`, contención de scroll y respeto a `prefers-reduced-motion` (con fallback JS de *light-dismiss*).
- **Control segmentado** (`.segmented`) en Agenda y Clientes.
- **Entrada numérica protagonista** (`.heroAmountInput`) inspirada en referencias de *Wise* (`1806648599` / `1761313715`) con escalado dinámico según longitud.
- **Notificaciones toast** (`#toast`) con confirmación visual y acceso directo para adjuntar comprobante.
- **Estados vacíos** (`.emptyState`) y **barra inferior de 3 accesos** (*Agenda*, *Clientes*, *Reportes*) con iconografía SVG y botón superior *Volver*.

### Pruebas
- Ampliada la suite automatizada de 24 a **29 pruebas** (`test/enhancements.test.cjs`) cubriendo `previewPay`, `portfolioSummary`, `handleBack`, edición/eliminación de clientes, anulación de `Cambio de acuerdo` y filtros.
