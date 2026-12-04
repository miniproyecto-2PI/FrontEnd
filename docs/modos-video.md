# Modos de video de la sala

La grilla calcula el tamaño de cada recuadro con `computeGridLayout`
(`src/utils/gridLayout.ts`). La proporción manda: un recuadro nunca se estira
para llenar el contenedor; si sobra espacio se reparte como margen y el
conjunto se centra.

## Reglas generales

- El contenedor se mide con `ResizeObserver`, no con `window.resize`, así que
  la rotación, el chat y la barra de controles reacomodan la grilla sin saltos.
- El alto disponible excluye la barra de controles y respeta
  `env(safe-area-inset-*)` y `dvh`/`svh`.
- `object-fit: cover` solo se usa cuando la proporción del recuadro y la del
  video difieren en 15 % o menos. Si difieren más, se usa `contain` para no
  recortar el rostro. Las pantallas compartidas siempre usan `contain`.
- El espejo se mantiene únicamente en la vista propia y nunca en una pantalla
  compartida.

## Comportamiento por modo

| Modo | Contenedor horizontal | Contenedor vertical (celular) |
|---|---|---|
| **Auto** | 1 persona: foco. 2: dos lado a lado. 3+: mosaico calculado. | 1: foco grande. 2: uno arriba y otro abajo. 3: foco vertical (principal arriba, dos miniaturas abajo). 4: 2×2. 5+: retrato con scroll. |
| **Foco** | Principal a la izquierda con proporción 16:9 y tira vertical de miniaturas a la derecha. | Principal arriba con proporción 3:4 limitada y tira horizontal de miniaturas debajo, con scroll horizontal si hay muchas. |
| **Mosaico** | Algoritmo con proporciones 16:9 y 4:3 (y la nativa del feed si encaja). Todos los recuadros miden lo mismo. | Algoritmo con proporciones 3:4, 4:5 y 1:1. Con 2 personas queda uno arriba y otro abajo. |
| **Retrato** | No fuerza orientación: usa el mismo cálculo que el mosaico. | 1–2 personas: una columna. 3+: dos columnas. Ancho entre 140 px y 420 px; si no cabe, scroll vertical. |

## Algoritmo

Para cada proporción candidata y cada número de columnas `c`:

1. `r = ceil(n / c)`.
2. Ancho disponible: `(W - (c - 1) * gap) / c`.
3. Alto disponible: `(H - (r - 1) * gap) / r`.
4. Ancho del recuadro: `min(anchoDisponible, altoDisponible * proporción)`.
5. Alto del recuadro: `ancho / proporción`.

Gana la combinación con mayor área. En empate se prefieren menos huecos en la
última fila y luego la proporción más cercana a la del video. La grilla y la
última fila incompleta se centran.

## Cómo probarlo en un celular real

1. Levanta el frontend con `npm run dev -- --host 0.0.0.0` y abre la IP de la
   computadora desde el celular (misma red Wi-Fi).
2. Entra a una sala con otra persona y prueba 1, 2, 3, 4, 5 y 9 participantes
   (puedes abrir varias pestañas o invitar a compañeros).
3. Gira el celular: la grilla debe reacomodarse sin parpadeos y sin dejar la
   barra de controles encima de un recuadro.
4. En el menú **Más** usa **Cambiar cámara** para alternar frontal y trasera.
5. Revisa que ningún rostro se vea estirado: si el recuadro y el video no
   coinciden, aparece un margen (letterbox) en vez de un recorte agresivo.
