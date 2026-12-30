# Mis préstamos · Android

Aplicación Android **offline-first** para el registro claro, exacto e intuitivo de préstamos personales y cobros en Bolivia (`America/La_Paz`, moneda `Bs`). Los datos residen en almacenamiento privado del dispositivo con respaldo opcional cifrado en tránsito hacia Google Drive (`appDataFolder`) o exportación portátil en `.zip`.

---

## Características principales

- **Contabilidad exacta en centavos enteros**: Sin errores de coma flotante; reparto determinista de residuos al dividir capital e interés entre cuotas (`ledger.js`).
- **Agenda diaria y semanal**: Resumen financiero superior (*Total por cobrar*, *Capital*, *Interés* y *Vencido*), tarjetas con estado de mora (`Vencido · X días`, `Para hoy`, `Cuota N de M`) y botón directo **Cobrar**.
- **Cobro con desglose en tiempo real**: Al ingresar el monto recibido (o elegir un chip rápido como *Cuota exacta* o *Solo interés*), muestra en vivo cuánto aplica a interés, cuánto a capital, saldo restante o qué cuotas futuras absorben el excedente.
- **Planes automáticos o manuales con vista previa en vivo**: 5 modalidades de interés (*Sin interés*, *Por todo el plazo*, *Por período sobre monto inicial*, *Sobre saldo*, *Solo interés*), frecuencias *Mensual*, *Semanal*, *Quincenal* y *Fecha fija*, más concepto/garantía opcional.
- **Gestión completa de clientes**: Búsqueda instantánea por nombre, celular o carnet; filtros (*Todos*, *Con deuda*, *Saldados*); edición y eliminación segura (si no tiene préstamos); enlaces directos a **Llamar** (`tel:`) y **WhatsApp** (`https://wa.me/`).
- **Historial inmutable y auditoría**: Registro de `Entrega`, `Cobro`, `Liquidación`, `Cambio de acuerdo`, `Cambio de plan`, `Anulación` y gestión de comprobantes fotográficos con anulación segura del último movimiento.
- **Reportes y comprobantes**: Filtrado por persona, préstamo y rango de fechas; totales de *Entregado*, *Cobrado* y *Flujo neto*; exportación a PDF / impresión nativa (`PrintManager`) y compartido en texto plano (`Intent.ACTION_SEND`).
- **Privacidad, Biometría y PIN**: `FLAG_SECURE` anti-capturas, `WebView` sin tráfico de red (`setBlockNetworkLoads(true)`), bloqueo biométrico/credencial del dispositivo + PIN propio de 4 dígitos (`PBKDF2WithHmacSHA256`, 120,000 iteraciones) con recuperación mediante autenticación del dispositivo.
- **Respaldos redundantes**:
  - **Google Drive automático** (`drive.appdata`): cada 2 días a las 23:00 hora de Bolivia mediante `WorkManager`, con deduplicación de comprobantes por SHA-256 y restauración atómica con rollback.
  - **Copia portátil `.zip`**: exportación e importación mediante selector de archivos de Android (Storage Access Framework) con validación estricta de esquema.

---

## Documentación técnica

- [Arquitectura y modelo de datos](docs/ARCHITECTURE.md)
- [Sistema de diseño e interacciones (`open-ui`)](docs/DESIGN_SYSTEM.md)
- [Seguridad, privacidad y respaldos](docs/BACKUP_AND_SECURITY.md)
- [Hoja de ruta para Google Play Store](docs/PLAY_STORE_CHECKLIST.md)
- [Ficha de tienda sugerida (Play Store)](docs/PLAY_STORE_LISTING.md)
- [Política de privacidad](docs/PRIVACY_POLICY.md)
- [Historial de cambios](CHANGELOG.md)

---

## Requisitos y compilación

### Compilar desde línea de comandos

Requiere **JDK 17–25** (el proyecto compila con `sourceCompatibility`/`targetCompatibility` Java 17; probado con OpenJDK 25 de Android Studio JBR), **Android SDK 35**, **Build Tools 36.0.0** y **Gradle 9.x**:

```powershell
# Desde Arena-Inicio-Fuentes/Prestamos
gradle :app:assembleDebug
```

El APK generado queda en `app/build/outputs/apk/debug/app-debug.apk`.

### Configurar Google Drive (OAuth)

El registro de clientes, préstamos y cobros funciona 100 % sin conexión. Para habilitar respaldos en Google Drive:

1. Activa **Google Drive API** en tu proyecto de Google Cloud.
2. Configura la pantalla de consentimiento OAuth agregando el scope `https://www.googleapis.com/auth/drive.appdata`.
3. Registra un cliente OAuth de tipo **Android** para el paquete `bo.prestamos.local` con el SHA-1 obtenido mediante `gradle :app:signingReport`.
4. En modo de prueba, agrega la cuenta de Google del usuario como usuario de prueba.

---

## Pruebas automatizadas

La lógica financiera, flujos de cobro, navegación, perfil y reportes se verifican con Node.js (`node:test`) sin dependencias externas:

```powershell
node --test test/*.test.cjs
```

Cobertura actual: **29 pruebas** distribuidas en:
- `test/ledger.test.cjs`: aritmética de centavos, fechas quincenales/bisiestas, cobros parciales, excedentes, liquidaciones y comprobantes.
- `test/consultas.test.cjs`: búsqueda, agenda semanal entre años, pendientes de comprobante y fechas en zona horaria `America/La_Paz`.
- `test/profile.test.cjs`: creación/edición de perfil, iniciales y flujo inicial de onboarding.
- `test/reports.test.cjs`: filtrado por cliente, préstamo, fechas y exclusión de anulaciones.
- `test/enhancements.test.cjs`: `previewPay`, `portfolioSummary`, `daysBetween`, `handleBack`, edición/eliminación de clientes, anulación de `Cambio de acuerdo` / préstamo erróneo y filtros de clientes.
