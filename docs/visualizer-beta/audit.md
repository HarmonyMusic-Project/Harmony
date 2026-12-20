# Auditoria del repositorio para Visualizador BETA (T01)

Fecha: 2026-12-20. Solo lectura del codigo; unicos ficheros creados: `docs/visualizer-beta/audit.md` y `STATUS.md`. Las rutas son relativas a la raiz del repo.

## 1. Veredicto

El repo es integrable sin romper nada, pero tres supuestos del brief **no se cumplen** y condicionan el diseno:

1. **No hay un panel "ecualizador" con filtros ni presets sonoros.** Lo que existe es una vista de visualizador (`src/components/general/VisualizerView.tsx`) con un selector de "looks" (Auto + ~30 looks Canvas2D de `src/util/visualizers.ts`). El "ecualizador" es solo el look `bars` (label `Equalizer`). El punto de extension es el selector de looks, no un panel de EQ.
2. **No existe `createMediaElementSource` en el repo.** El audio nunca pasa por Web Audio: los analizadores leen una **copia via `HTMLMediaElement.captureStream()`** (`src/util/audioLevels.ts`, `src/util/mixOutput.ts`). Esto es mas seguro para la regla "no tocar el audio", pero `captureStream` no existe en Safari/iOS, asi que ahi no hay PCM en vivo.
3. **Hay un singleton de contexto por modulo, no uno compartido.** `audioLevels.ts` y `mixOutput.ts` crean cada uno su `AudioContext` (`let context`). No hay un contexto unico ni un EQ/gain global.

Stack real: Next 15.4.8 (App Router, SPA estatica `/`), React 18.3.1, TS 5.5.3 estricto, Chakra UI 2.10.9, jotai 2.16, bun (`bun.lock`), Biome 1.9 (solo formato/imports; `linter.enabled=false`), tests con `bun:test`, framer-motion 11, Million.js solo en build de produccion. **No hay Three.js** (`node_modules/three` no existe). No supuse Vite/Zustand/R3F.

## 2. Stack

| Aspecto | Dato (fuente) |
|---|---|
| Gestor / lockfile | bun 1.5.0 local, `bun.lock`. Next avisa de multiples lockfiles: elige `C:\Users\tnfAngel\package-lock.json` (fuera del repo) como raiz de trazas. Preexistente. |
| React / TS | react 18.3.1, react-dom 18.3.1, typescript 5.5.3; `tsconfig.json` con `strict`, `noUncheckedIndexedAccess`, `noPropertyAccessFromIndexSignature`, `verbatimModuleSyntax`, target ES2017, `moduleResolution: Bundler` |
| Bundler / framework | Next 15.4.8 (webpack por defecto, `next build`); `output: process.env.NEXT_OUTPUT` (`standalone` en Docker) |
| SPA / SSR | `src/app/page.tsx` + `layout.tsx`; build reporta `/` como `○ Static`. Todo el player es cliente (`'use client'`) |
| Tests | `bun test` (`bun:test`), 5 ficheros `*.test.ts` en `src/util/`. No hay script `test` en `package.json` |
| Lint | `bun run lint` = `lint:biome` (`biome check --write .`, **escribe en disco**) + `lint:tsc` (`tsc --noEmit`) |
| Estilos | Chakra UI + emotion; props de estilo en JSX; `framer-motion` para transiciones |
| i18n | **Ninguna.** Cadenas en ingles hardcodeadas en componentes |
| Estado global | jotai: `src/atoms/*` (p. ej. `currentMediaAtom`, `mediaControlsAtom`, `currentSecondsAtom`, `visualizerModeAtom`, `visualizerStyleAtom`, `visualizerOptionsAtom` con `atomWithStorage` en localStorage) |
| Three.js | No. Cualquier WebGL seria codigo propio (o dependencia nueva a evaluar) |
| Dependencias de media | `react-player ^3.4`, `mediabunny` (+ encoders mp3/flac, ya cargados con `import()` dinamico en `src/util/convertAudio.ts` y `localLibrary.ts`) |
| Despliegue | `Dockerfile` (bun, standalone), `.github/workflows/container.yml`. Sin service worker, sin CSP en `next.config.js` (solo CORS `*`) |

## 3. Componente del visualizador, modos y punto de extension

- Entrada de UI: `src/components/layout/Controls.tsx` define `toggleVisualizer` (l. 98) y lo pasa como `onOpenVisualizer` a `NowPlaying` (`src/components/layout/NowPlaying.tsx` l. 95-115, clic en caratula/titulo). Video y visualizador son excluyentes (`toggleVideo`/`toggleVisualizer`).
- Montaje: `src/components/screens/IndexScreen.tsx` l. 61-64, 161: `showVisualizer = visualizerMode && hasMedia` y `<AnimatePresence>{showVisualizer && <VisualizerView key='visualizer' />}`. Se desmonta al cerrar o al cambiar de pagina (`useNav.ts`, `usePageUrl.ts` ponen `visualizerModeAtom` a false). Import estatico (no lazy).
- `VisualizerView` (default export, l. 492): contiene un `Menu` (selector de look, `CHOICES = ['auto', ...LOOKS.map(id)]`, l. 123), un `Popover` de opciones (`OptionsPanel`, l. 441), `CloseButton`, y `Stage` (l. 177) que posee **un unico canvas 2D, un unico `requestAnimationFrame`** y un `Analyser` (de `visualizers.ts`). Cleanup del efecto: `cancelAnimationFrame` + `ResizeObserver.disconnect` (correcto bajo StrictMode).
- Contrato de look (`src/util/visualizers.ts`): `Look { id, label, cover, trail?, options?, rotatable?, create?, draw(frame, state) }`; `Frame` lleva `bands[64]`, `peaks`, `wave[256]`, `bass/mid/treble`, `beat`, `hit`, `playing`, `color()/blend()`. `LOOKS` (l. 1678) y `lookById` (l. 1709) son el registro.
- Persistencia de eleccion: `visualizerStyleAtom` (`harmony.visualizer`), `visualizerOptionsAtom` (`harmony.visualizer.options`). Un id desconocido cae a `'ring'` (`CHOICES.includes(style) ? style : 'ring'`), asi que BETA no rompe si el flag se quita.
- **Hallazgo de honestidad (preexistente):** `Analyser.step` (visualizers.ts ~l. 150-165) **inventa bandas y onda con senos y reloj** cuando no hay datos (`if (!heard) ... Math.sin(...)`), y `hit`/`beat` es un pico de graves sobre media movil, no un kick. BETA no debe heredar esa sintesis: debe mostrar "no disponible" o usar solo el estado `reactivo` real.

## 4. Grafo de audio existente

```
ReactPlayer x2 (deck 0 / deck 1)  -> <audio> HTMLMediaElement (crossOrigin='anonymous' si canReadAudio())
  src/components/general/MediaPlayer.tsx  l.928-1050 (renderDeck), refs deckRefs[]
  |
  |-- salida audible: el PROPIO elemento (volumen/muted/playbackRate de React). Web Audio NO esta en la ruta audible
  |        salvo durante un mix con swap de graves (ver MixOutput abajo)
  |
  |-- tap de analisis (audioLevels.ts): element.captureStream()
  |        -> AudioContext (singleton audioLevels.context, new AudioContext(), resume() en listenTo)
  |        -> MediaStreamAudioSourceNode (se desconecta y recrea en cada listenTo)
  |             |-> AnalyserNode `analyser` fft 256, smoothing .75  (4 bandas, sonda de caratula)
  |             |-> AnalyserNode `fine`     fft 2048, smoothing .55 (visualizador: readSpectrumDb / readWaveform / binHz)
  |        (sin conexion a destination: nunca audible)
  |
  '-- MixOutput (mixOutput.ts, solo durante crossfade/automix con eq):
         captureStream x2 -> contexto propio (mixOutput.context) -> MediaStreamSource -> BiquadFilter(lowshelf 220 Hz)
         -> Gain -> master Gain -> {AnalyserNode meter, destination}. Los elementos se silencian (volume*(1-blend)) mientras habla el grafo;
         fail()/giveUp() devuelven el sonido a los elementos si el contexto no corre o hay silencio >0.6 s.
```

Quien crea que:
- `HTMLAudioElement`: `react-player` (2 decks, `display:none`, 0x0). Otros `new Audio()` son sondas (`MediaPlayer.tsx` l. 845, `automix.ts` l. 31, `localLibrary.ts` l. 116).
- `AudioContext`: `audioLevels.ts` l. 45 (`context ??= new AudioContext()`) y `mixOutput.ts` l. 105 (otro distinto). `OfflineAudioContext(1,1,22050)` en `automix.ts` l. 97 para decodificar.
- `MediaElementAudioSourceNode`: **ninguno**. `MediaStreamAudioSourceNode`: `audioLevels.ts` l. 62 y `mixOutput.ts` l. 130.
- `AnalyserNode`: `audioLevels.ts` (2) y `mixOutput.ts` (meter). EQ: solo el lowshelf de MixOutput durante mix. Gain: solo MixOutput. Destino: solo MixOutput. Crossfade: dos decks + `MixOutput` + `mixLive` (`src/util/mixLive.ts`, estado plano con `progress`/`gone`).
- Puerta de lectura: `canReadAudio()` (`audioLevels.ts`): false en la app de escritorio sin `window.api.readableAudio` (leer pararia el audio). Ahi no hay tap.
- `player.element` (`src/util/playerElement.ts`) apunta al deck sonando; lo fijan `onPlaying`, `onLoadedMetadata` y el mix (l. 393-394).

Implicacion: el tap de BETA debe **colgar del mismo `source` de `audioLevels.ts`** (anadir un tercer receptor/analizador, o exportar un `getTap()`), no abrir otro `captureStream` ni otro `AudioContext`. No requiere tocar la ruta audible.

## 5. Origen de pistas

| Origen | Como se reproduce | PCM en vivo (captureStream) | PCM offline (fetch+decode) | CORS | Identidad estable | Clasificacion BETA |
|---|---|---|---|---|---|---|
| YouTube via servidor de streaming propio | `api.getStreamURL(id)` -> `https://harmony-streaming.tnfangel.com/stream/<id>.m4a` (dev `localhost:4005`; Discord `/.proxy/streaming`) | Si, si el navegador soporta `captureStream` y la pagina tiene `crossOrigin='anonymous'` (el servidor lo permite, comentario en `MediaPlayer.tsx` l. 935) | Si: `fetch(api.getStreamURL(id))` + `decodeAudioData` (ya lo hace `automix.study`) | OK (comentario en codigo); `next.config.js` solo afecta al propio origen | `media.id` (id YouTube) estable; **no hay revision/hash** del contenido | Completo (en vivo + offline) en Chrome/Edge/Firefox; "solo reactivo" no aplica; en Safari sin `captureStream` -> offline posible pero sin tap en vivo |
| Archivo local | `localFileOf(id)` -> `URL.createObjectURL(file)` (`localLibrary.ts`, `automix.ts` l. 127); ids `local:...` (`localFiles.ts` `LOCAL_PREFIX`) | Si (blob mismo origen) | Si, tope `LOCAL_READ_LIMIT` 80 MiB en `automix.ts`; por encima solo reproduce | N/A (blob) | id `local:`; falta hash de contenido (usar tamano+mtime+nombre o hash propio) | Completo hasta 80 MiB; por encima "solo reactivo" |
| Blob de armado (deck inactivo) | `prepare()` baja la cancion entera a un blob y el deck la reproduce (`automix.ts` l. 130-137) | Si | Ya decodificado por `read()` | N/A | Mismo id | Completo |
| App de escritorio (`window.api`) | `api.audioBase` (desktop) si existe | Solo si `window.api.readableAudio` | Probable (misma URL) pero no verificable aqui | No verificable | id YouTube | "no disponible" salvo `readableAudio`; no hacer bypass |
| Discord Activity | URLs `/.proxy/...` (`api.ts` `getPrefix`) via `discordSDK` (`AppFlow.tsx`) | Depende del proxy; no verificable aqui | Idem | Same-origin via proxy | id YouTube | unverified; tratar como "reactivo si hay tap, si no no disponible" |
| Video mode | `api.getVideo...` (imagen sin sonido, `VideoView.tsx`) | El audio sigue siendo el deck | n/a | n/a | n/a | Sin impacto |
| SDK/DRM | No hay EME ni SDK de terceros en el repo | n/a | n/a | n/a | n/a | n/a |
| Iframe YouTube | Evitado a proposito (URL `.m4a` para que react-player no elija el embed, `api.ts` l. 102) | n/a | n/a | n/a | n/a | n/a |

Navegadores: `captureStream` ausente en Safari/iOS (comentario en `audioLevels.ts` l. 40: "Firefox and Safari differ here"); Firefox expone `mozCaptureStream` que el codigo **no** usa, asi que hoy Firefox tambien queda en animacion simple. iOS ademas no deja fijar `volume` (`canFade()` en `automix.ts`). En iOS/Firefox BETA queda "no disponible" en vivo; el analisis offline (fetch+decode) puede dar una linea de tiempo aun sin tap, pero el efecto "reactivo" no.

## 6. API de reproduccion y reloj

- Estado: `mediaControlsAtom` (`isPlaying`, `volume`, `isMuted`, `isLooping`, `isLoading`, `isBuffering`), `currentMediaAtom`, `currentSecondsAtom` (se actualiza en `onTimeUpdate`, que llega a ~4 Hz del navegador, **no apto como reloj de render**), `upNextAtom`, `currentPlaylistAtom`.
- Mutaciones: play/pause por `playing={...}` de `ReactPlayer`; seek con `seekTo(to)` en `MediaPlayer.tsx` l. 787 (usa `playerRef.current.seekTo` o `currentTime`, con reintento a 350 ms); evento `harmony-sync` y `followHost` para salas (`socket.io`, host/oyente, correccion de deriva).
- Eventos de elemento disponibles: `onPlaying`, `onPause`, `onEnded`, `onSeeked`, `onWaiting`, `onDurationChange`, `onLoadedMetadata`, `onCanPlay`, `onError`.
- Reloj autoritativo: `player.element.currentTime` (el `HTMLMediaElement` activo). Es lo que BETA debe leer en cada frame, ademas de `playbackRate` (cambia durante un mix beatmatched). No hay un "clock" propio.
- Cola/automix: `upNextAtom`, `automixAtom`; `automix.ts` ya analiza (`study(id)` -> `Analysis` con tempo/beats/tonalidad, cacheado en memoria en un `Map`; **no persiste a IndexedDB**).
- Discontinuidades a detectar: `onSeeked`, cambio de `media.id`, `onEnded`+loop, swap de decks en mix (`player.element` cambia sin evento de React), `playbackRate != 1`.

## 7. CSP, headers, service worker, workers/WASM

- `next.config.js` `headers()`: solo CORS permisivo (`Access-Control-Allow-Origin: *`). **Sin CSP**, sin COOP/COEP (no hay `SharedArrayBuffer`; correcto para iOS). Sin service worker (ningun `serviceWorker`/`manifest` en `src`).
- Workers: ya existe `new Worker(new URL('./automixWorker.ts', import.meta.url))` con fallback a hilo principal (`automix.ts` l. 40-50). Mismo patron valido para BETA (webpack empaqueta el worker). Sin WASM en el repo.
- Discord Activity: el sandbox de Discord impone su propia CSP/proxy (`/.proxy`); no verificable desde aqui, marcar como riesgo para workers/`blob:`. La app de escritorio puede bloquear la lectura de audio (`readableAudio`).
- Login/popups: `CookieLoginModal.tsx` y `AccountMenu`; sin impacto en workers.

## 8. Linea base (ejecutada en esta auditoria)

Entorno: Windows 11, bun 1.5.0, Node en PATH. Sin cambios de codigo antes de medir. `git status` solo muestra `?? .claude/` (preexistente, no mio).

| Comando | Resultado real |
|---|---|
| `bun tsc --noEmit` | exit 0, sin errores |
| `bun biome check .` (equivalente a `lint:biome` **sin `--write`**, para no modificar el repo) | exit != 0: **120 errores, 155 ficheros revisados**. Casi todos formato y orden de imports (p. ej. `AppFlow.tsx`, `automix.ts`, `api.ts`, `IndexScreen.tsx`), mas 1 `suppressions/parse`. 35 arreglos "unsafe" sin aplicar. **Preexistente** |
| `bun run lint` | **No ejecutado tal cual**: `lint:biome` lleva `--write` y reformatearia ~120 ficheros ajenos. Marcado `unverified`; usar `bun biome check .` como puerta y comparar el recuento (120) antes/despues |
| `bun test` | 57 pass, 0 fail, 169 expects, 5 ficheros (`blissPoint`, `cookieParser`, `localFiles`, `lyricsLoader`, `ytmusic`) |
| `NODE_ENV=production bun next build` | exit 0; "Compiled successfully in 11.0s"; ~30 s totales. Aviso de multiples lockfiles (preexistente). Rutas: `/` 108 kB, First Load JS **393 kB**; compartido 101 kB (chunks 258 = 43.9 kB, 4bd1b696 = 54.1 kB, otros 2.6 kB); `/_not-found` 999 B |

Tamano del bundle: la unica cifra medida es la salida de Next arriba. No medi el peso por modulo del visualizador clasico (`visualizers.ts` 1790 lineas + `VisualizerView.tsx` 637 lineas van en el chunk de `/` porque el import es estatico). El build escribio en `.next/` (directorio de artefactos ya existente y no versionado).

Fallos preexistentes a no confundir con regresiones:
1. 120 errores de `biome check` (formato/imports; 1 `suppressions/parse`).
2. Aviso de lockfiles multiples de Next.
3. `lint:biome` con `--write` es peligroso como puerta de CI.
4. No hay script `test` en `package.json` (los tests solo corren con `bun test`).
5. `any` presente en codigo existente (`Frame.o: any`, `lookState: any`, `Look.draw(state: any)`), incompatible con el requisito de "sin `any`" solo si BETA lo reutiliza: debe definir sus propios tipos.

## 9. Tabla de integracion

| Actual | Punto de integracion | Riesgo | Mitigacion |
|---|---|---|---|
| Selector de looks `CHOICES` (`VisualizerView.tsx` l. 123) y menu (l. 566+) | Anadir entrada "Visualizer BETA" tras `auto`/looks, detras de un flag; `visualizerStyleAtom` guarda `'beta'` | Un id desconocido cae a `ring` (seguro); romper el orden de `LOOKS` altera Auto | No insertar BETA en `LOOKS` (Auto lo rotaria): entrada propia fuera de `LOOKS`; el clasico sigue por defecto |
| `Stage` monta canvas 2D + RAF (l. 177-345) | Cuando `style === 'beta'` renderizar un `BetaStage` cargado con `React.lazy`/`import()`; el efecto de `Stage` debe pausarse para no tener dos RAF | Dos loops simultaneos, doble canvas, memoria | Render condicional: `style==='beta' ? <BetaStage/> : <Stage/>`; cada uno limpia su RAF al desmontar |
| Tap de analisis (`audioLevels.ts`: `source`, `fine`) | Exportar un acceso de solo lectura (`getTap()` -> `{context, source}` o analizador adicional) y reutilizarlo; `player.element` para reloj | Crear un 2.o `captureStream`/contexto duplica coste y puede romper el `MixOutput`; `source` se recrea en cada `listenTo` | Anadir receptor al `source` existente y re-suscribirse en cada `listenTo`; nunca conectar a `destination`; no llamar `resume()` fuera de gesto |
| Reloj: `currentSecondsAtom` ~4 Hz | Leer `player.element.currentTime` y `playbackRate` por frame; detectar seek (`onSeeked`), cambio de `media.id`, swap de deck | `player.element` cambia en mix; saltos por buffering | Cursor monotonico; reiniciar en discontinuidad; sin `setTimeout` para eventos |
| Analisis offline: `automix.study(id)`/`read()` ya baja+decodifica a mono 22.05 kHz y analiza en worker (`automixWorker.ts`) | Reutilizar la decodificacion/fetch; nuevo worker BETA para features adicionales | Doble descarga/decodificacion de la misma pista; picos de memoria en movil | Compartir bytes/decodificado con `automix` (cache por id); aplicar topes 64/256 MiB; liberar buffers; `LOCAL_READ_LIMIT` ya existe (80 MiB) |
| Cache de analisis: `Map` en memoria en `automix.ts`, sin persistencia | IndexedDB nuevo para SongDNA, clave id + version de algoritmo | iOS: sin OPFS/SAB; sin revision de contenido -> cache obsoleta | IndexedDB; clave con id + huella (duracion, tamano); invalidar por version |
| `Analyser.step` sintetiza datos sin tap | BETA no usa `Analyser`; estado explicito `live/offline/unavailable` | Mostrar movimiento falso | Mostrar "no disponible" y UI sobria si `readSpectrumDb()` es null |
| `canReadAudio()` falso en escritorio sin `readableAudio` | Respetar; BETA "no disponible" | Tentacion de bypass | No hacer bypass, mensaje corto |
| Sin i18n | Cadenas en ingles consistentes con el resto | Ninguno | Mantener ingles; centralizar textos en un modulo para i18n futuro |
| Sin test script | Anadir tests `bun:test` junto al codigo (patron `*.test.ts`) | `bun test` recoge todo el repo | Nombrar `*.test.ts`; correr `bun test` |
| `lint:biome --write` | Puerta de calidad = `bun biome check <rutas del visualizador>` sin `--write` + `tsc --noEmit` | Reformateo masivo accidental | Comprobar solo ficheros nuevos; no ejecutar `bun run lint` |
| Mobile: iOS sin `captureStream` ni `volume` | Perfil Eco, estado `reactivo`=no disponible en vivo; analisis offline permite timeline | Experiencia pobre en iOS | Documentarlo; no depender de WebGPU/SAB/OPFS |
| Discord Activity / proxy | Workers y `blob:` quiza restringidos | Fallo silencioso | Detectar y degradar sin romper el player (fallback a hilo ya existente) |

## 10. Decision de primer slice

**Slice 1 (T02 en adelante): "BETA opt-in vacio pero real", sin render nuevo todavia.**

1. Flag de feature (localStorage/atom `harmony.visualizer.beta`, apagado por defecto) y entrada "Visualizer BETA" en el menu de `VisualizerView` (fuera de `LOOKS`).
2. Cuando se elige, `React.lazy(() => import('...visualizer-beta'))` monta un `BetaStage` con canvas propio y estado textual (`aria-hidden` en canvas + texto breve), y desmonta el `Stage` clasico. Volver al clasico = un clic en el mismo menu, sin pausar nada.
3. Un modulo `tap` de solo lectura sobre `audioLevels.ts` (sin cambiar su comportamiento) y un lector de reloj sobre `player.element`, con estado honesto `live | unavailable`.
4. Primer dibujo: Canvas2D a perfil Eco con datos reales minimos (espectro/onda reales, sin sintetizar). WebGL2/Three.js se decide en T05 tras medir en movil; no se instala nada ahora.

Razon: toda la integracion pasa por `VisualizerView.tsx` + `audioLevels.ts` + `player.element`; con eso se valida lazy, reversibilidad, cleanup StrictMode y el tap honesto antes de invertir en analisis offline, SongDNA o efectos. Reutilizar el analisis de `automix.ts` es el segundo slice.

## 11. Pendientes y no verificado

- No se probo en dispositivo real (Chrome Android, Safari iOS), ni Discord Activity ni la app de escritorio.
- Peso por modulo del visualizador clasico: no medido.
- `captureStream` en Firefox (`mozCaptureStream`) no esta soportado por el codigo actual; decidir si BETA lo anade (T03).
- Valores del tope de memoria (64/256 MiB) y `LOCAL_READ_LIMIT` (80 MiB) no medidos en movil.

## 12. Grafo de audio tras T03 (tap y reloj del BETA)

Cambio en el codigo existente: solo **aditivo** en `src/util/audioLevels.ts` (CRLF conservado): una interfaz `AnalysisTap`, una variable `tap` que `listenTo` rellena despues de `source.connect(fine)` (`{ context, analyser: fine, generation }`, `generation` sube en cada cancion) y la funcion `getAnalysisTap()` (devuelve `tap` si hay `source`, si no `null`). Nada de lo que `listenTo` ya hacia cambia: mismos nodos, mismas conexiones, mismo `resume()` (preexistente, desde `onPlaying`). `mixOutput.ts`, `MediaPlayer.tsx` y `playerElement.ts` **no se tocan**.

```
<audio> deck activo (player.element)  --salida audible: el propio elemento (sin cambios)
  |
  |-- [reloj] BETA lee currentTime, playbackRate, paused, ended, readyState  (solo lectura)
  |      + escucha seeking/seeked/ratechange/play/playing/pause/waiting/canplay/ended/emptied/loadstart/loadedmetadata
  |      -> playerAudioAdapter (discontinuityId) -> MediaClock (us enteros, ancla + deriva suave)
  |
  '-- captureStream() -> audioLevels.context -> MediaStreamAudioSourceNode `source`
           |-> AnalyserNode `analyser` (fft 256)   -> SoundWave (sin cambios)
           '-> AnalyserNode `fine` (fft 2048, .55)  -> visualizador clasico (sin cambios)
                    ^
                    '-- [tap BETA] audioTap: getFloatFrequencyData / getFloatTimeDomainData en buffers PROPIOS
                        (sin nodo nuevo, sin connect, sin cambiar fftSize/smoothing/dB, sin resume/suspend/close)
       (ningun nodo de este contexto llega a destination: nunca audible)

MixOutput (crossfade con swap de graves): sin cambios; el BETA no lo importa ni lo lee.
```

- Rutas audibles nuevas: **0**. Nodos nuevos: **0**. Segundo `captureStream`/`AudioContext`: **no**.
- Estado honesto del tap (`audio/audioTap.ts`): `live` solo si hay `source` y el contexto esta `running`; si no `unavailable` con motivo: `no-player`, `not-readable` (app de escritorio sin `readableAudio`), `no-capture` (Safari/iOS sin `captureStream`; Firefox, porque el player no usa `mozCaptureStream`), `not-started` (aun no suena o el navegador nego la copia por CORS), `suspended` (el contexto espera un gesto; el BETA no llama `resume()`). En el panel, `no-capture`/`not-readable` = "not available"; el resto = `idle` (aun no se sabe), nunca movimiento inventado.
- Silencio: `getFloatFrequencyData` da `-Infinity`; el tap lo guarda como `minDecibels` (suelo de la escala) y las bandas salen 0, nunca NaN.
- Comparticion de `fine`: leer el espectro desde dos consumidores afecta al suavizado temporal del analizador si ambos leen; con BETA montado el `Stage` clasico no esta montado (T02), asi que en la practica solo lee el BETA. `SoundWave` usa el otro analizador.
- Reloj: maestro = `player.element.currentTime`. `MediaClock` extrapola solo en `playing`, corrige como mucho un 25 % del tiempo transcurrido por lectura (nunca retrocede ni salta mientras suena), salta y cuenta `epoch` si la diferencia supera 200 ms, y se congela en pausa/buffering/fin. Calibracion: positivo = visual antes, ±250 ms. `AudioTap.outputLatencyMs()` usa `getOutputTimestamp()` si es valido (si no `outputLatency + baseLatency`, si no `null`), pero el reloj **no lo aplica por defecto** (latencia 0): el elemento no suena a traves de ese contexto y su `currentTime` puede ya descontar la latencia del dispositivo; decidirlo requiere medir en dispositivo real (unverified).
- Discontinuidades (`discontinuityId`): `seeking`, `emptied`/`loadstart`, cambio de `media.id`, cambio de elemento (swap de deck en mix, sin evento), cambio de `playbackRate`, y saltos sin evento (atras > 0.25 s, p. ej. `loop`; adelante > esperado + 1 s, p. ej. sincronizacion de sala).
- Uso actual: `BetaStage` crea el adaptador al montar, consulta estado a 4 Hz (se salta con pestana oculta) y lo destruye al desmontar (quita todos los listeners del elemento). Aun no hay bucle de render que consuma `MediaClock` (llega con el render, T05+).
