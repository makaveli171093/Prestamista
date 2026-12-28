# Arquitectura del proyecto

## Visión general

**Mis préstamos** sigue una arquitectura híbrida minimalista de **cero dependencias externas en el frontend**:

1. **Capa nativa Android (`bo.prestamos.local`)**: Gestiona seguridad (`BiometricPrompt`, `PinAccess`, `FLAG_SECURE`), persistencia atómica en disco (`AtomicFile`), cámara/galería (`FileProvider`), impresión (`PrintManager`), compartición (`Intent.ACTION_SEND`), navegación Atrás (`OnBackInvokedCallback` / `onBackPressed`) y respaldos (`Cloud`, `PortableCopy`).
2. **Capa WebView local (`app/src/main/assets/`)**: HTML5 + CSS3 + JavaScript estricto ejecutado localmente desde `file:///android_asset/index.html` con `setBlockNetworkLoads(true)`.

```text
+---------------------------------------------------------------+
|                        Main.java (Activity)                   |
|  - BiometricPrompt + PinAccess (PBKDF2WithHmacSHA256)         |
|  - OnBackInvokedCallback -> JS handleBack()                   |
|  - WebView (blockNetworkLoads=true, allow tel:/wa.me intents) |
+---------------------------+-----------------------------------+
                            | @JavascriptInterface ("Android")
                            v
+---------------------------------------------------------------+
|              Assets WebView (HTML / CSS / JS)                 |
|  - ledger.js  : Cálculos en centavos, planes, previewPay      |
|  - app.js     : Estado, Agenda, Clientes, Detalle, Modales    |
|  - report.js  : Agregación de historial y exportación PDF/txt |
|  - profile.js : Perfil del propietario y onboarding inicial   |
+---------------------------+-----------------------------------+
                            | AtomicFile (synchronized LOCK)
                            v
+---------------------------------------------------------------+
|          Almacenamiento privado (getFilesDir())               |
|  - ledger.json : { clients, loans, profile }                  |
|  - <uuid>.jpg  : Comprobantes comprimidos (max 1920px, Q85)   |
+---------------------------------------------------------------+
```

---

## Puentes nativos (`Main.Bridge`)

| Método JS (`Android.*`) | Dirección | Descripción |
| --- | --- | --- |
| `read()` | Sync -> `String` | Lee `ledger.json` mediante `AtomicFile` bajo `LOCK` (requiere `unlocked`). |
| `save(data)` | Sync -> `boolean` | Escribe `ledger.json` atómicamente (`startWrite`/`finishWrite`/`failWrite`). |
| `attach(loanId, eventId)` | Async -> `attached(...)` | Abre diálogo nativo para cámara (`CAMERA`) o galería (`PICK`), escala máx. 1920 px y guarda JPEG 85 %. |
| `photo(fileName)` | UI nativa | Valida regex `[a-f0-9-]+\.jpg` y muestra el comprobante en un `AlertDialog`. |
| `printReport()` | UI nativa | Envía el `WebView` actual (estilizado con `@media print`) a `PrintManager`. |
| `shareText(title, text)` | Intent nativo | Abre el selector `ACTION_SEND` (`text/plain`) para compartir resúmenes por WhatsApp/SMS. |
| `exportCopy()` / `importCopy()` | Async | Dispara `PortableCopy` para generar o restaurar un `.zip` mediante SAF. |
| `connect()` / `backup()` / `restore()` / `status()` | Async / Sync | Gestiona Google Sign-In (`drive.appdata`), respaldo manual/programado con `WorkManager` y restauración. |
| `configurePin()` / `hasAccessPin()` | UI nativa | Configura o verifica el PIN de 4 dígitos en `PinAccess`. |
| `initialSetupDone()` / `finishInitialSetup()` | Sync | Persiste la finalización del flujo de bienvenida. |

---

## Modelo de datos (`ledger.json`)

```json
{
  "profile": {
    "name": "María López",
    "business": "Inversiones López",
    "phone": "71234567",
    "tone": "Café",
    "showOnReport": true
  },
  "clients": [
    {
      "id": "uuid",
      "name": "Carlos Pérez",
      "phone": "71112233",
      "ci": "1234567 LP"
    }
  ],
  "loans": [
    {
      "id": "uuid",
      "client": "client-uuid",
      "concept": "Capital tienda",
      "label": "Préstamo de Bs 1000.00 · 2026-12-01",
      "rows": [
        { "date": "2027-01-01", "capital": 50000, "interest": 5000 }
      ],
      "history": [
        {
          "id": "uuid",
          "time": "2026-12-01T14:00:00.000Z",
          "kind": "Entrega",
          "amount": 100000,
          "terms": { "start": "2026-12-01" },
          "plan": [],
          "photo": "uuid.jpg"
        }
      ]
    }
  ]
}
```

### Reglas financieras (`ledger.js`)

1. **Unidad base**: Todos los importes (`capital`, `interest`, `amount`) se almacenan como enteros en **centavos** (`1 Bs = 100`).
2. **Validación de entrada**: `money(value)` acepta hasta 9 dígitos enteros y 2 decimales (`.` o `,`).
3. **Reparto de residuos**: Al dividir entre `n` cuotas, las primeras `x % n` cuotas reciben `1` centavo adicional para garantizar `sum(cuotas) === total`.
4. **Simulación pura de cobros (`previewPay`)**: Calcula la aplicación exacta sobre la cuota objetivo, el manejo de faltantes (`Dejar pendiente`, `Reprogramar`, `Perdonar`) y el reparto cronológico de excedentes (`Capital` o `Interés` primero) sin mutar el estado original hasta confirmar.
5. **Resumen de cartera (`portfolioSummary`)**: Calcula totales de *Capital en calle*, *Interés proyectado*, *Monto vencido* y *Para hoy* en una sola pasada lineal.
6. **Zona horaria**: Toda fecha calendario se interpreta y formatea en `America/La_Paz` (`UTC-4`).

---

## Navegación y botón Atrás (`handleBack`)

1. Si hay un Bottom Sheet (`<dialog id="dlg">`) abierto → se cierra (`closeDialog()`).
2. Si el usuario está en una sub-vista (`detail`, `missing`, `backup`, `profile`) → regresa a la pestaña principal de origen (`lastMainTab`).
3. Si está en `Clientes` con el panel de búsqueda abierto → cierra la búsqueda y restablece el filtro.
4. Si está en `Clientes` o `Reportes` → regresa a `Agenda`.
5. Si ya está en `Agenda` → `Main.java` muestra confirmación nativa para salir de la aplicación.
