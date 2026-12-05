---
name: "Rotación — Rojo Táctico"
description: "Variante competitiva de alto contraste para Rotación: rojo intenso dominante, negro azulado y grafito, titulares blancos condensados y cortes angulares tipo póster."
---

## Overview

**Rotación — Rojo Táctico** traslada la energía inmediata de la tienda competitiva de VALORANT a un visor web independiente para Umbrel. Frente a la variante cálida en basalto y ámbar, esta dirección apuesta por zonas amplias en rojo intenso (`#FF4655` y `#BD0C2D`), superficies en negro azulado (`#0B0E14` y `#10131A`) y grafito (`#191C22` → `#272A31`), titulares blancos grandes y condensados, líneas diagonales y cortes angulares secos sin reproducir logotipos ni iconos del cliente del juego.

## Colors

- **Rojo Táctico (`#FF4655` / `#BD0C2D`):** Acento dominante en botones, bandas angulares del póster Prime, indicadores activos y corazones de favoritos.
- **Negro Azulado y Grafito (`#0B0E14` → `#10131A` → `#191C22` → `#272A31`):** Capas de fondo y tarjetas con filetes fríos de 1px (`#2D3548`).
- **Blanco Puro (`#F8FAFC`) y Pizarra Clara (`#CBD5E1`):** Máxima legibilidad en titulares condensados y metadatos técnicos.

```yaml
colors:
  primary: "#FF4655"
  on-primary: "#0B0E14"
  primary-container: "#BD0C2D"
  on-primary-container: "#FFFFFF"
  secondary: "#CBD5E1"
  on-secondary: "#0B0E14"
  secondary-container: "#273042"
  on-secondary-container: "#F8FAFC"
  tertiary: "#38BDF8"
  on-tertiary: "#082F49"
  error: "#FFB4AB"
  on-error: "#690005"
  success: "#4ADE80"
  on-success: "#052E16"
  background: "#0B0E14"
  on-background: "#F8FAFC"
  surface: "#10131A"
  surface-dim: "#0B0E14"
  surface-bright: "#272A31"
  surface-container-lowest: "#0B0E14"
  surface-container-low: "#151922"
  surface-container: "#191C22"
  surface-container-high: "#1E2534"
  surface-container-highest: "#273042"
  on-surface: "#F8FAFC"
  surface-variant: "#2B1519"
  on-surface-variant: "#CBD5E1"
  outline: "#64748B"
  outline-variant: "#2D3548"
  scrim: "#0B0E14"
```

## Typography

**Barlow Condensed** aporta titulares blancos altos, condensados y tensos; **Plus Jakarta Sans** sostiene la lectura de controles y listas de packs; **JetBrains Mono** asegura precisión tabular en PV y temporizadores.

```yaml
typography:
  display-lg:
    fontFamily: "Barlow Condensed"
    fontSize: 72px
    fontWeight: 800
    lineHeight: 68px
    letterSpacing: -1px
  display-lg-mobile:
    fontFamily: "Barlow Condensed"
    fontSize: 32px
    fontWeight: 800
    lineHeight: 32px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Barlow Condensed"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: 0px
  headline-lg-mobile:
    fontFamily: "Barlow Condensed"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: 0px
  headline-sm:
    fontFamily: "Barlow Condensed"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 24px
    letterSpacing: 0.4px
  title-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.3px
  label-sm:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.5px
  mono-lg:
    fontFamily: "JetBrains Mono"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.5px
  mono-md:
    fontFamily: "JetBrains Mono"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.4px
```

## Layout & Spacing

Composición de póster táctico con barra mínima superior («Tienda», «Skins», acceso a avisos, región y «Consultar tienda»), banner superior dominante para el lote Prime con zona roja angular y fila de cuatro ofertas diarias debajo (4 columnas en escritorio, 2 en móvil) con reloj de renovación separado.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 24px
```

## Elevation & Depth

Capas planas en negro azulado y grafito con cortes angulares, líneas diagonales sutiles y filetes nítidos de 1px (`outline-variant`). Sin sombras blandas ni desenfoques decorativos.

## Shapes

Aristas secas (`0px` y `2px`) para reforzar el carácter táctico y angular, reservando `9999px` únicamente para puntos de estado mínimos.

```yaml
rounded:
  none: 0px
  xs: 2px
  sm: 2px
  DEFAULT: 2px
  md: 4px
  full: 9999px
```

## Motion & Micro-interaction

Respuestas instantáneas y secas (`100ms`) en cambios de filtro, despliegue de packs, favoritos y conmutadores de aviso.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

Español directo y competitivo. Sin saldos de cuenta, sin botones de compra y sin relleno.

## Do's and Don'ts

- **Sí:** Priorizar el rojo intenso, el arte protagonista y la jerarquía del lote sobre las ofertas diarias.
- **Sí:** Permitir abrir packs en Skins y marcar/desmarcar skins individuales con corazón visible.
- **No:** Reproducir logotipos o iconos oficiales del cliente del juego.
- **No:** Mostrar saldos ni controles de compra.
