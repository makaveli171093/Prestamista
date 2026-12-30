# Versión iOS (`ios/swift-app`)

Adaptación nativa de **Mis préstamos** para **iPhone y iPad (iOS 15.0+)** construida en Swift (`UIKit` + `WKWebView`), compartiendo exactamente la misma lógica financiera y diseño visual (`app/src/main/assets/`) que la aplicación Android.

---

## Arquitectura nativa iOS (`ios/MisPrestamos/`)

| Archivo | Equivalente Android | Responsabilidad en iOS |
| --- | --- | --- |
| [AppDelegate.swift](../ios/MisPrestamos/MisPrestamos/AppDelegate.swift) / [SceneDelegate.swift](../ios/MisPrestamos/MisPrestamos/SceneDelegate.swift) | Ciclo de vida `Activity` | Controla primer plano/segundo plano, ventana de gracia de `20 s` y escudo de privacidad al minimizar. |
| [MainViewController.swift](../ios/MisPrestamos/MisPrestamos/MainViewController.swift) | `Main.java` | Pantalla nativa *Arena* con logotipo `HelpTech_LP` claro/oscuro, `WKWebView` offline (`WKScriptMessageHandler`), cámara (`UIImagePickerController`), galería (`PHPickerViewController`), impresión (`UIPrintInteractionController`), compartir (`UIActivityViewController`), enlaces `tel:`/`wa.me` y protección opcional contra capturas. |
| [PinAccess.swift](../ios/MisPrestamos/MisPrestamos/PinAccess.swift) | `PinAccess.java` | PIN exclusivo de 4 dígitos con `PBKDF2-HMAC-SHA256` (120,000 iteraciones) guardado en **iOS Keychain**; exige crear PIN en el primer inicio y usa `LocalAuthentication` (Face ID / Touch ID / código) únicamente en *"Olvidé mi PIN"*. |
| [LedgerStore.swift](../ios/MisPrestamos/MisPrestamos/LedgerStore.swift) | `Main.readLedger` / `writeLedger` | Lectura y escritura atómica de `ledger.json` y comprobantes `.jpg` en `Application Support/Prestamos/` con protección `completeUnlessOpen`. |
| [ZipBackup.swift](../ios/MisPrestamos/MisPrestamos/ZipBackup.swift) | `PortableCopy.java` | Empaqueta y restaura copias `.zip` (`STORE` + descompresión `DEFLATE` mediante `Compression`), 100 % compatibles con Android e integradas con **Archivos / iCloud Drive** (`UIDocumentPickerViewController`). |
| [ios-bridge.js](../app/src/main/assets/ios-bridge.js) | `@JavascriptInterface` | Traduce llamadas síncronas `Android.*` usando `window.__PRESTAMOS_IOS_BOOT__` inyectado en `.atDocumentStart` y mensajes `WKScriptMessageHandler`. |

---

## Cómo compilar en macOS / Xcode

*(La compilación binaria `.ipa` requiere macOS con Xcode 15 o posterior).*

1. Si modificaste archivos en `app/src/main/assets/`, sincroniza la carpeta de recursos iOS:
   ```bash
   node ios/sync-assets.mjs
   ```
2. En tu Mac, abre el proyecto:
   ```bash
   open ios/MisPrestamos/MisPrestamos.xcodeproj
   ```
3. En **Signing & Capabilities**, elige tu **Team** de Apple Developer y ajusta el **Bundle Identifier** si lo vas a subir a TestFlight/App Store (por ejemplo `bo.helptechlp.prestamos`).
4. Selecciona un simulador de iPhone o tu dispositivo físico y pulsa **Run (⌘R)**.

### Compilación automática en GitHub Actions (sin Mac local)
Se incluye el flujo [.github/workflows/ios-build.yml](../.github/workflows/ios-build.yml) que ejecuta automáticamente las pruebas Node y compila el objetivo `iphonesimulator` sin firma (`CODE_SIGNING_ALLOWED=NO`) en corredores `macos-latest` de GitHub.
