# Propuesta de Mejora Visual y UI (`ui/open-ui-proposal`)

Propuesta de rediseño visual y de micro-interacciones construida sobre la rama `ui/open-ui-proposal`, siguiendo la metodología de **`open-ui`** (`AI.md`) y adaptada al sistema cálido **Arena** de *Mis préstamos*.

---

## Referencias `open-ui` consultadas

| Área de la app | Referencia `open-ui` (`reference_code`) | Aplicación en *Mis préstamos* |
| --- | --- | --- |
| **Hero de Cartera y Detalle** | **CRED** (`1431045725`), **Wallet** (`1888712259`), tag `Progress` | Tarjeta Hero con profundidad cálida y **anillo circular de progreso** (`<progress class="progressRing">`) que muestra el porcentaje de cartera al día en *Agenda* y el porcentaje de capital recuperado en *Detalle del préstamo*. |
| **Selector táctil de cuotas y montos** | **CRED** (`1915569769`, `1876688200`) | En *Nuevo préstamo*, chips de monto rápido (`Bs 500`–`Bs 5000`) y **control deslizable táctil de cuotas** (`1..24+`) acompañado de botones stepper `−` / `+` y campo numérico sincronizado. |
| **Entrada numérica y estado de cobro** | **Wise** (`1806648599`, `1761313715`) | Campo numérico protagonista con escalado tipográfico dinámico y **borde reactivo por estado** (`exact`, `partial`, `excess`, `empty`) + barra compacta de cobertura de cuota en vivo. |
| **Barra inferior flotante y cabecera blur** | **CRED** (`1814000077`), tag `Blur` | Cabecera sticky translúcida (`backdrop-filter: blur(12px)`) y **barra de navegación inferior tipo cápsula flotante** con micro-escala en el ícono activo. |
| **Lista de tarjetas y avatares** | **Wallet** (`1888712259`), tags `Stagger`, `Card`, `Avatar` | Entrada escalonada sutil de tarjetas (`.staggerList` con `sibling-index()` y fallback CSS variable) y **avatares circulares** por cliente coloreados según su estado real (*En mora*, *Al día*, *Saldado*). |
| **Confirmación de acción y modales** | **Cash App** (`1183069635`), **Toss** (`1025110028`), tag `Bottom Sheet` | `<dialog class="sheetDialog">` anclado abajo con asa y `@starting-style`; `#toast` animado con check SVG y acción directa para adjuntar foto. |

---

## Criterios de diseño verificados (`AI.md`)

- **State (Estados)**: El campo de cobro distingue visualmente monto vacío (`empty`), pago parcial (`partial`), cuota exacta (`exact`) y abono con excedente (`excess`) antes de confirmar. El anillo de progreso refleja valores discretos `0..100` directamente desde `loanStats()` y `portfolioSummary()`.
- **Layout (Disposición)**: La cápsula flotante inferior mantiene `padding-bottom: 104px` en `<main>` y respeta `env(safe-area-inset-bottom)`. El anillo de `Agenda` se alinea a la derecha sin comprimir la cifra `Total por cobrar` ni las 3 métricas inferiores.
- **Motion (Movimiento)**: Todas las transiciones de tarjetas (`.staggerList`), anillo (`--value`), sheet (`translateY`) y toast (`toastSlideUp`) están condicionadas a `@media (prefers-reduced-motion: no-preference)`. Con `prefers-reduced-motion: reduce`, el movimiento espacial se desactiva y solo permanecen cambios inmediatos o fundidos breves.
- **Visual Style (Estilo visual)**: Se conservan los tokens originales **Arena** (`#FBF8F3` / `#171615`), contrastes legibles en modo claro/oscuro y cifras tabulares (`tabular-nums`).
- **Accessibility (Accesibilidad)**:
  - Los anillos usan `<progress class="progressRing">` nativo con `aria-label` descriptivo y el centro numérico lleva `aria-hidden="true"` para evitar lectura duplicada.
  - El deslizador de cuotas ofrece alternativa directa de teclado/botones (`−`, `+` y `<input type="number">`).
  - Se incluye soporte para `@media (forced-colors: active)`.
- **Resilience (Resiliencia)**: Fallbacks explícitos mediante `@supports` para `animation-delay: calc(sibling-index() * 0.1s)`, `background-clip: border-area` (`mask-image`) y `attr(value type(<number>))` (`--value` inline + `syncProgressRing()`).

---

## Comparativa resumida (`main` → `ui/open-ui-proposal`)

- **Agenda**: De tarjeta plana a tarjeta tipo cartera con anillo de salud de cartera (`% al día`) y revelación escalonada de cobros.
- **Clientes**: De bloques de texto sin avatar a tarjetas con avatar circular por estado de deuda y entrada progresiva.
- **Nuevo préstamo**: De entrada manual pura a chips de monto frecuente + deslizador táctil con marcas (`1`, `6`, `12`, `18`, `24+`) y botones `−`/`+`.
- **Detalle de préstamo**: De barra horizontal simple a tarjeta con anillo circular de capital recuperado.
- **Navegación**: De barra plana de borde a borde a cápsula flotante translúcida y cabecera con desenfoque.
