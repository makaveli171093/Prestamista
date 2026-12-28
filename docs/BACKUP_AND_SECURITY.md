# Seguridad, privacidad y respaldos

## 1. Aislamiento del WebView y datos

- **Sin tráfico de red en la interfaz**: `web.getSettings().setBlockNetworkLoads(true)` impide que el HTML/JS local realice peticiones externas.
- **Lista blanca de enlaces externos**: `shouldOverrideUrlLoading` bloquea toda navegación dentro del `WebView` y únicamente delega al sistema operativo enlaces `tel:` y `https://wa.me/` para contactar a un cliente registrado.
- **Protección contra capturas de pantalla**: `WindowManager.LayoutParams.FLAG_SECURE` en `Main.java` bloquea capturas, grabación de pantalla y previsualización de contenido en el selector de tareas recientes de Android.
- **Escritura atómica**: `ledger.json` se lee y escribe mediante `android.util.AtomicFile` bajo un monitor estático `LOCK`, evitando archivos truncados ante cortes de energía.

---

## 2. Control de acceso (Biometría + PIN)

- **Bloqueo del dispositivo**: Al reanudar la actividad (`onResume`), si el dispositivo tiene pantalla de bloqueo configurada (`KeyguardManager.isDeviceSecure()`), se exige `BiometricPrompt` (`BIOMETRIC_STRONG | DEVICE_CREDENTIAL`).
- **PIN secundario de 4 dígitos (`PinAccess.java`)**:
  - Derivado con `PBKDF2WithHmacSHA256` (120,000 iteraciones, 256 bits) y salt aleatorio de 16 bytes (`SecureRandom`).
  - Verificación en tiempo constante (`MessageDigest.isEqual`).
  - Límite de intentos: bloqueo temporal de 60 segundos cada 5 intentos fallidos.
- **Recuperación segura sin contraseñas maestras**: Se eliminó el código fijo anterior; al pulsar *"Olvidé mi PIN"*, la app solicita una re-autenticación explícita mediante `BiometricPrompt` con credenciales del dispositivo antes de permitir definir un nuevo PIN.
- **Fluidez en cámara y cambios breves de app**:
  - La bandera `awaitingActivityResult` evita exigir doble autenticación cuando el usuario regresa de tomar una foto (`CAMERA`), elegir una imagen (`PICK`), exportar/importar `.zip` (`EXPORT`/`IMPORT`) o conectar Google Drive (`LOGIN`).
  - Una ventana de gracia de `20 segundos` (`GRACE_MS = 20_000L`) permite consultar brevemente WhatsApp o la calculadora sin perder el ritmo, manteniendo oculto el `WebView` (`View.INVISIBLE`) mientras la app está en segundo plano.

---

## 3. Respaldo en Google Drive (`Cloud.java`)

- **Permiso mínimo**: Solicita únicamente `https://www.googleapis.com/auth/drive.appdata` (carpeta oculta privada de la app en Drive).
- **Programación automática**: `WorkManager` programa respaldos cada 2 días a las 23:00 (`America/La_Paz`) con restricción `NetworkType.CONNECTED`.
- **Deduplicación y verificación**:
  - Los comprobantes se almacenan como objetos `img-<sha256>`, evitando re-subir imágenes repetidas entre versiones.
  - Cada archivo subido se descarga inmediatamente y se compara byte a byte (`Arrays.equals`) antes de aceptarlo como verificado.
  - Se conservan las **2 copias más recientes** y se purgan snapshots antiguos e imágenes huérfanas.
- **Tolerancia y atomicidad**:
  - Si un comprobante local referenciado en el historial no existiera en el dispositivo al subir la copia, el respaldo continúa y reporta el conteo de ausentes en el estado en lugar de quedar bloqueado indefinidamente.
  - Al restaurar desde Drive, se valida la estructura mediante `PortableCopy.check()`, se verifican hashes SHA-256 de cada imagen descargada y, ante cualquier error previo a escribir `ledger.json`, se eliminan los archivos recién escritos (rollback).

---

## 4. Copia portátil `.zip` (`PortableCopy.java`)

- **Exportación**: Empaqueta `prestamos-v1.json` junto con todos los comprobantes existentes referenciados en el historial; si alguno faltara en disco, completa el `.zip` e informa al usuario.
- **Importación segura**:
  - Valida límites de tamaño (`32 MB` para el JSON y `16 MB` por imagen) y espacio libre en caché.
  - Valida expresiones regulares estrictas para `id`, `client`, `movement`, `date` y nombres de archivo `[a-f0-9-]{1,64}\.jpg` (prevención de *Zip Slip* / *Path Traversal*).
  - Verifica integridad referencial (`loan.client` debe existir en `clients`) y revierte imágenes importadas si la restauración falla antes del commit.
