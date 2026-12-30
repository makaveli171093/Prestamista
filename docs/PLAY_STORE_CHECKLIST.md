# Hoja de ruta para publicar en Google Play Store

Documento de planificación técnica y administrativa para llevar **Mis préstamos** (desarrollado por **HelpTech_LP**) desde la rama `main` hasta producción en Google Play Console.

---

## 1. Cambios técnicos pendientes antes de compilar el `.aab`

> En esta rama no se modifica código; estos puntos se aplicarán cuando se prepare la versión `release` sobre `main`.

1. **Actualizar SDK objetivo a Android 16 (`API 36`)**
   - Desde el **31 de agosto de 2026**, Google Play exige `targetSdk 36` o superior para apps nuevas y actualizaciones.
   - En `app/build.gradle`, elevar `compileSdk 35` / `targetSdk 35` a **`compileSdk 36`** / **`targetSdk 36`**.
2. **Definir el `applicationId` definitivo**
   - El paquete actual `bo.prestamos.local` debe revisarse antes de la primera publicación (por ejemplo, `bo.helptechlp.prestamos`), ya que **una vez publicado en Play Store es permanente e irreversible**.
   - Si cambia el `applicationId`, actualizar también:
     - `android:authorities` del `FileProvider` en `app/src/main/AndroidManifest.xml` (y el puente en `Main.java` si corresponde).
     - El cliente OAuth Android en Google Cloud Console.
3. **Configurar firma `release` y generación de `.aab`**
   - Google Play exige **Android App Bundle (`.aab`)** (`gradle :app:bundleRelease`), no `.apk`.
   - Crear un Keystore de subida (`.jks`) privado, guardarlo fuera del repositorio con respaldo seguro, configurar `signingConfigs.release` (leyendo secretos desde `local.properties` o variables de entorno) y activar **Play App Signing** en Google Play Console.
4. **Habilitar R8 / ProGuard de forma segura**
   - Al activar `minifyEnabled true` y `shrinkResources true` en `buildTypes.release`, agregar `proguard-rules.pro` conservando:
     - Los métodos anotados con `@JavascriptInterface` en `Main$Bridge`.
     - La clase `Cloud$Job` utilizada por `androidx.work.WorkManager`.
5. **Versionado inicial**
   - Ajustar `versionCode` y `versionName` en `app/build.gradle` antes de subir cada paquete.

---

## 2. Configuración de Google Cloud OAuth para Producción

Actualmente el cliente OAuth funciona en modo *Prueba* (limitado a correos agregados manualmente en *Usuarios de prueba*). Para que cualquier usuario de Play Store pueda usar **Conectar Google Drive**:

1. En **Google Play Console → Configuración → Integridad de la app**, copiar la huella **SHA-1 del certificado de firma de la app** (la firma definitiva gestionada por Play App Signing).
2. En **Google Auth Platform → Clientes**, registrar ese SHA-1 (y conservar el SHA-1 de tu keystore de subida/pruebas si deseas probar antes de subir).
3. En **Google Auth Platform → Público**, cambiar el estado de publicación a **En producción**.
4. En **Centro de verificación**, completar la verificación de marca y del scope restringido/sensible `https://www.googleapis.com/auth/drive.appdata`:
   - URL pública de la [Política de privacidad](PRIVACY_POLICY.md) alojada en dominio/GitHub Pages.
   - Explicación clara de que `drive.appdata` almacena únicamente respaldos privados del usuario en su carpeta oculta de Drive.
   - Video corto de demostración mostrando el flujo de inicio de sesión y respaldo dentro de la app.

---

## 3. Declaraciones obligatorias en Google Play Console

### A. Declaración de Servicios Financieros (punto crítico)
Google Play aplica una política estricta a apps de **Préstamos Personales** (prohíbe plazos menores a 60 días, exige licencias crediticias locales, TAE/APR, etc.).

- **Postura correcta de esta app**: *Mis préstamos* **no otorga préstamos, no capta ni transfiere dinero, ni conecta con entidades financieras**. Es una **agenda / libreta contable offline** de uso personal para anotar acuerdos propios y comprobantes.
- **Al llenar el cuestionario**:
  - Declarar que la aplicación **no ofrece préstamos personales ni productos financieros regulados**.
  - Revisar el texto de la ficha en [PLAY_STORE_LISTING.md](PLAY_STORE_LISTING.md) para evitar términos que sugieran otorgamiento automático de crédito o préstamos en línea.

### B. Permisos declarados (`AndroidManifest.xml`)
La app cumple desde el origen con las restricciones de permisos sensibles:

| Permiso | Estado | Justificación para revisión |
| --- | --- | --- |
| `INTERNET` | Declarado | Usado únicamente si el usuario conecta su propia cuenta de Google Drive para respaldos (`drive.appdata`); el `WebView` local tiene `setBlockNetworkLoads(true)`. |
| `USE_BIOMETRIC` | Declarado | Usado únicamente como respaldo de recuperación en *"Olvidé mi PIN"* para verificar al propietario del teléfono. |
| `READ_CONTACTS`, ubicación, almacenamiento amplio, `QUERY_ALL_PACKAGES` | **No solicitados** | Acceso a imágenes mediante selector del sistema (`ACTION_OPEN_DOCUMENT`) y cámara vía `FileProvider` sin permisos invasivos. |

### C. Seguridad de los datos (*Data Safety*)
- **¿Recopila o comparte datos del usuario con terceros/desarrollador?**: **No** (el desarrollador **HelpTech_LP** no opera servidores ni telemetría).
- **Datos almacenados localmente en el dispositivo**: Nombres/teléfonos/carnets de clientes anotados por el usuario, importes, notas y fotografías de comprobantes (eliminables manualmente o al desinstalar la app).
- **Transferencia opcional cifrada en tránsito**: Si el usuario conecta Google Drive, los respaldos se envían cifrados por HTTPS a su propia carpeta privada `appDataFolder` en Google Drive.

### D. Clasificación de contenido y cuenta
- **Cuestionario IARC**: Sin violencia, anuncios ni contenido restringido (clasificación *Para todos* / *PEGI 3* / *Everyone*).
- **Prueba cerrada obligatoria**: Si la cuenta de Play Console es personal y posterior al 13 de noviembre de 2023, completar **12 testers inscritos de forma continua durante 14 días** antes de solicitar acceso a Producción.

---

## 4. Activos gráficos necesarios antes de enviar a revisión

- **Ícono de tienda**: `512 × 512 px` PNG (32 bits, sin bordes transparentes excesivos).
- **Gráfico de funciones (banner)**: `1024 × 500 px` PNG o JPEG.
- **Capturas de pantalla**: Entre **2 y 8 capturas** de teléfono (`9:16` recomendado).
  - *Tip*: En *Mi perfil*, activar temporalmente **"Permitir capturas de pantalla"** para capturar las vistas reales con datos de ejemplo limpios (Agenda, Nuevo préstamo, Cobro con desglose, Detalle y Reportes).
- **Sitio web / Política pública**: Publicar [PRIVACY_POLICY.md](PRIVACY_POLICY.md) como página web accesible (`https://...`) para enlazarla tanto en Play Console como en Google Cloud OAuth.
