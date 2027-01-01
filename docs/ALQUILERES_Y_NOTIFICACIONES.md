# Módulo de Alquileres y Notificaciones de Cobro

Este documento describe la extensión implementada en la rama `feat/alquileres-notificaciones` manteniendo intacta la rama `main` (exclusiva de préstamos).

## 1. Navegación y estructura de pantallas

- **Barra inferior (3 pestañas)**:
  1. **Agenda** (`agenda()`): Combina cuotas de préstamos y cobros mensuales de alquileres para **Hoy y vencidos** y **Próximos 7 días**, además de una tarjeta superior de **Recordatorios (hoy y mañana)** con acceso directo a cobrar o enviar recordatorio por WhatsApp.
  2. **Préstamos** (`clients()`): Mantiene toda la gestión de clientes, búsqueda por nombre/celular/CI, avatares por estado, creación de préstamos, planes automáticos/manuales, cobros parciales, liquidación y comprobantes.
  3. **Alquileres** (`rentals()`): Gestión dedicada de inquilinos, datos personales, inmueble/cuarto, monto mensual (`Bs`), día de pago y cobro mes a mes.
- **Menú de tres puntos (`⋮`)**:
  - Ahora contiene **Reportes** junto con *Mi perfil*, *Sin comprobante*, *Respaldo*, *Modo oscuro/claro* y *Configurar PIN de acceso*.

## 2. Modelo de datos de Alquileres (`ledger.json`)

Cada elemento dentro de `state.rentals[]` almacena:

```json
{
  "id": "uuid",
  "tenant": {
    "name": "Nombre completo",
    "ci": "Carnet de identidad",
    "phone": "Teléfono / WhatsApp",
    "unit": "Depto 2B / Cuarto 3",
    "notes": "Garantía u observaciones"
  },
  "monthlyAmount": 150000,
  "billingDay": 15,
  "startDate": "2027-01-01",
  "nextDueDate": "2027-01-15",
  "pendingAmount": 150000,
  "active": true,
  "history": []
}
```

- Al cobrar el mes completo (`payRental()`), `nextDueDate` avanza un mes ajustado al último día válido del mes (`nextMonthlyDate()`) y `pendingAmount` se restablece al monto mensual.
- Ante abonos parciales se permite **dejar saldo pendiente** en el mismo período o **cerrar mes y avanzar al siguiente**.

## 3. Notificaciones el día del cobro y 1 día antes

- **Motor nativo (`Reminders.java` + `BootReceiver.java`)**:
  - Crea el canal `cobros_recordatorios` (`IMPORTANCE_HIGH`) con título y texto expandido (`BigTextStyle`).
  - Evalúa `ledger.json` en zona horaria `America/La_Paz` (`today` y `today.plusDays(1)`).
  - Construye mensajes explícitos con **quién** y **cuánto** debe pagar (ej. *"María debe pagar Bs 250.00 hoy (Cuota 1 de 3)."* / *"Mañana toca cobrar Bs 1800.00 de alquiler a Lucía Mamani (Depto 2B)."*).
  - Evita notificaciones repetidas en el mismo día usando clave única (`sent_<fecha>`) por elemento, fecha y monto, y se reprograma tras reiniciar el teléfono (`BOOT_COMPLETED`).
  - En *Mi perfil* (`profile.js`) se puede activar/pausar, cambiar la hora diaria (por defecto `08:00`) y disparar una **Notificación de prueba**.
