# Política de Privacidad — Mis préstamos

**Última actualización:** 30 de diciembre de 2026  
**Desarrollador:** HelpTech_LP  
**Contacto:** makaveli171093@gmail.com

---

## 1. Naturaleza de la aplicación

**Mis préstamos** es una aplicación de libreta y agenda personal para registrar préstamos, fechas de vencimiento, cobros y comprobantes fotográficos.  
La aplicación **no otorga créditos, no procesa pagos ni se conecta a servidores propiedad del desarrollador**.

---

## 2. Datos que registras y dónde se guardan

Toda la información que introduces en la aplicación (tu perfil opcional, nombres o teléfonos de clientes, montos, notas, historial de movimientos y fotografías de comprobantes) se almacena **exclusivamente de forma local en el almacenamiento privado de tu dispositivo**.

**HelpTech_LP no recopila, no lee, no vende ni transmite tus datos a servidores propios ni a terceros.** La aplicación no incluye publicidad ni herramientas de rastreo o analítica.

---

## 3. Permisos del dispositivo

La aplicación solicita únicamente permisos mínimos necesarios para sus funciones:

- **Internet (`INTERNET`)**: Utilizado únicamente si tú decides conectar tu cuenta de Google para respaldos en Google Drive. La interfaz principal bloquea cargas de red externas y funciona completamente sin conexión.
- **Biometría / Bloqueo del dispositivo (`USE_BIOMETRIC`)**: Utilizado exclusivamente bajo tu solicitud al pulsar *"Olvidé mi PIN"* para confirmar que eres el propietario del dispositivo antes de restablecer el PIN de la aplicación. No accedemos ni almacenamos datos biométricos; la verificación la realiza el sistema operativo Android.
- **Cámara y selector de archivos / imágenes**: Invocados únicamente cuando decides adjuntar una foto de comprobante o exportar/importar una copia portátil `.zip`.

---

## 4. Respaldo opcional en Google Drive (`drive.appdata`)

Si decides vincular tu cuenta mediante **"Conectar Google Drive"**:

- La aplicación solicita únicamente el permiso `https://www.googleapis.com/auth/drive.appdata`.
- Este permiso da acceso **únicamente a una carpeta oculta y privada de la propia aplicación dentro de tu Google Drive**, sin acceso a tus demás archivos, documentos ni fotos personales.
- El desarrollador no tiene acceso a tu cuenta ni a los archivos guardados en tu Drive.
- Puedes revocar el acceso en cualquier momento desde la configuración de seguridad de tu cuenta de Google (`myaccount.google.com/permissions`).

---

## 5. Seguridad local

- El acceso a la aplicación se protege mediante un **PIN de 4 dígitos** derivado localmente con `PBKDF2WithHmacSHA256`.
- Por defecto se bloquean las capturas de pantalla (`FLAG_SECURE`), opción que puedes ajustar desde *Mi perfil*.
- Las copias portátiles `.zip` y los respaldos de `appDataFolder` no emplean cifrado adicional con contraseña propia: el usuario es responsable de resguardar los archivos `.zip` exportados fuera del teléfono.

---

## 6. Eliminación de datos

Dado que todos los datos residen en tu dispositivo o en tu propia carpeta privada de Google Drive:
- Puedes eliminar registros o desinstalar la aplicación para borrar los datos locales del dispositivo.
- Puedes eliminar las copias almacenadas en Drive desde la gestión de aplicaciones conectadas en tu cuenta de Google Drive.

---

## 7. Cambios a esta política

Cualquier actualización futura de esta Política de Privacidad se publicará en esta misma ubicación indicando la fecha de última revisión. Si tienes dudas o consultas, escribe a **makaveli171093@gmail.com**.
