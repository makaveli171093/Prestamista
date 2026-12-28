# Sistema de diseño e interacciones

La interfaz mantiene la identidad cálida **Arena** (modo claro y oscuro automáticos mediante `prefers-color-scheme`) enriquecida con patrones de interacción del catálogo **`open-ui`** (`21ar/open-ui`) y prácticas modernas de plataforma web (**Modern Web Guidance**).

---

## Paleta de color y tokens (`style.css`)

| Token | Modo Claro | Modo Oscuro | Uso |
| --- | --- | --- | --- |
| `--background` | `#FBF8F3` | `#171615` | Fondo principal |
| `--surface` | `#F1ECE4` | `#252423` | Tarjetas, inputs y barra inferior |
| `--surface-strong` | `#E8DFD3` | `#312E2B` | Fondos de íconos y pistas |
| `--primary` | `#5C534A` | `#F1E6DB` | Hero, acciones primarias y foco |
| `--accent` / `--line` | `#C8BBA8` | `#514D48` | Bordes y divisores |
| `--text` | `#2A2520` | `#F1EEEB` | Texto principal |
| `--success` / `--success-bg` | `#15803D` / `#DCFCE7` | `#4ADE80` / `#143622` | Cobros, estado *Saldado* y barra de progreso |
| `--warning` / `--warning-bg` | `#B45309` / `#FEF3C7` | `#FBBF24` / `#3D2B10` | Cuotas *Para hoy* y advertencias |
| `--error` / `--error-bg` | `#B91C1C` / `#FEE2E2` | `#F87171` / `#3E1818` | Cuotas *En mora* y errores |
| `--info` / `--info-bg` | `#1D4ED8` / `#DBEAFE` | `#60A5FA` / `#172B49` | Préstamos *Al día* y entregas |

---

## Patrones adoptados de `open-ui`

1. **Entrada numérica protagonista (Wise · refs `1806648599` y `1761313715`)**
   - En *Nuevo préstamo* y *Registrar cobro*, el importe principal usa `.amountInputCard` + `.heroAmountInput` con tipografía tabular grande (`2.05rem`) que escala dinámicamente (`scaleHeroInput`) conforme crece el número de dígitos.
   - Se acompaña de **chips rápidos** (`.quickChips`: *Cuota exacta*, *Solo interés*) y un **resumen en vivo** (`.liveSummary`) que actualiza capital, interés y excedente sin esperar a enviar el formulario.

2. **Diálogo tipo Bottom Sheet (`open-ui` tag `Bottom Sheet` + `Modern Web Guidance`)**
   - El `<dialog id="dlg" class="sheetDialog" closedby="any">` se presenta anclado al borde inferior en móvil con asa visual (`.sheetHandle`) y botón de cierre explícito.
   - Animación de entrada/salida en el top-layer mediante `@starting-style`, `transition-behavior: allow-discrete` y `overlay`, con `overscroll-behavior: contain` en `dialog:modal` y `::backdrop` para evitar desplazamiento del fondo.
   - Incluye fallback JavaScript de *light-dismiss* por coordenadas de puntero cuando `closedBy` no está soportado.
   - Bajo `@media (prefers-reduced-motion: reduce)`, se elimina la traslación vertical y se conserva únicamente un fundido corto (`0.1s`).

3. **Control segmentado (`open-ui` tag `Segmented Control`)**
   - `.segmented` agrupa las vistas exclusivas en **Agenda** (*Hoy y vencidos* / *Próximos 7 días* con contador) y **Clientes** (*Todos* / *Con deuda* / *Saldados*).

4. **Confirmación de éxito accionable (`open-ui` tag `Success State` · Cash App `1183069635` / Toss `1025110028`)**
   - `#toast` (`role="status"`, `aria-live="polite"`) confirma entregas, cobros, liquidaciones y ediciones sin interrumpir la lectura, ofreciendo en cobros/préstamos un acceso directo de 1 toque a **Adjuntar foto**.

5. **Estados vacíos serenos (`open-ui` tag `Empty State`)**
   - `.emptyState` convierte pantallas sin datos (*Todo al día*, *Empieza tu cartera*, *Comprobantes al día*) en tarjetas claras con iconografía SVG y llamada a la acción única cuando aplica.

6. **Navegación inferior de 3 pilares**
   - Barra fija con íconos SVG y etiquetas para **Agenda**, **Clientes** y **Reportes**; el menú `⋮` queda reservado a configuración y mantenimiento (*Mi perfil*, *Sin comprobante*, *Respaldo*, *PIN de acceso*).
