# Open Reader

Lector de libros en el navegador. Abre el archivo que quieras —**EPUB, MOBI,
AZW3, FB2, CBZ o PDF**—, resalta en cinco colores, subraya, tacha, deja notas al
margen, marca páginas, busca dentro del libro y guarda citas. El archivo nunca
sale de tu equipo: no hay cuentas, no hay servidor y no hay subida.

**En vivo:** https://open-reader.eridu.top · **Escritorio:** `release/OpenReader.exe`

[![Support on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/jdsalasca)

## Qué hace

- **Un motor para todos los formatos.** [foliate-js](https://github.com/johnfactotum/foliate-js)
  renderiza texto reflowable y páginas fijas, con capa de texto real en los PDF
  (por eso se puede seleccionar y resaltar).
- **Como un libro de papel.** Pasa la página con animación de hoja girada y
  elige entre una página o dos a la vista, en EPUB/MOBI/AZW3/FB2 y también en
  PDF, CBZ y EPUB de diseño fijo. El tamaño de letra, interlineado, tipografía,
  ancho de columna y márgenes se ajustan en Ajustes (y el zoom en los fijos).
- **Notas y marcadores.** Resaltado, subrayado, ondulado y tachado, en ámbar,
  óxido, salvia, cielo e iris. Cada marca admite una nota escrita.
- **Notas al margen.** Las notas del capítulo aparecen como tarjetas al lado de
  la página, con su color, su cita y un «me gusta». Se apagan en Ajustes.
- **Buscar en el libro.** `Ctrl+F`, resultados agrupados por capítulo con la
  frase y el salto exacto al pasaje.
- **Citas.** Selecciona un fragmento y guárdalo como cita: sale una tarjeta de
  1200×800 con el texto, el autor y el libro, descargable en PNG. Las citas
  quedan marcadas con ★ y salen aparte en la exportación.
- **Descargar y exportar a PDF.** El menú ⋮ del lector baja el archivo original
  (EPUB, MOBI, AZW3, FB2, CBZ o PDF) o arma una edición A5 en PDF con portada,
  portadilla, capítulos, cursivas y negritas, encabezados y folios. Los cómics
  CBZ salen como un PDF con sus páginas.
- **Exporta a `.eridu` o Markdown.** El `.eridu` es el respaldo completo (JSON
  con extensión propia); el Markdown deja las notas listas para pegar en un
  trabajo, con cita textual, capítulo y nota.
- **Reabrir con un clic.** Al elegir un libro el navegador recuerda el archivo;
  la próxima vez basta pulsar la tarjeta de la estantería, sin volver a buscarlo.
  Cada libro recibe una portada propia y estable, generada a partir del título,
  y la portada ofrece **Continuar leyendo** con el último libro y su progreso.
- **Estantería compartida.** Cualquiera puede dejar un libro en el servidor
  (máx. 20 MB; se guardan los últimos 10) y cualquiera puede verlo y abrirlo.
  Al abrirlo se descarga una copia que queda en tu dispositivo -aunque la
  estantería del servidor rote- y tus notas siguen siendo locales. El servidor
  solo acepta formatos de libro reales (comprueba los bytes mágicos) y sirve
  los archivos como descarga, nunca como página.
- **Nombres limpios y libros más livianos.** Antes de subir, el navegador
  recomprime las imágenes pesadas del EPUB (hasta 900 px) o del CBZ (hasta
  1600 px), reempaqueta el ZIP y convierte los FB2 en FBZ; PDF, MOBI y AZW3 se
  suben tal cual. En el servidor, un algoritmo determinista limpia los nombres
  tipo libgen (`{autor}`, `(año, editorial)`, `{hash}`, `[serie]`, `libgen.li`)
  y deriva título, autor y nombre de descarga.
- **Tres idiomas.** Español, English y 简体中文, con detección automática del
  idioma del dispositivo. La tuerca de la portada cambia idioma y tema.
- **Pensado para el celular.** En pantallas de teléfono el libro abre en
  **lectura vertical continua** a pantalla completa, con texto más grande
  (115 %) y márgenes justos; en Ajustes → Disposición se cambia a **Páginas**
  (hoja a hoja, tipo Kindle: toque a la izquierda/derecha pasa página y al
  centro muestra los controles). La barra superior e inferior se esconden
  solas y vuelven con un toque; mientras están ocultas queda abajo una
  **pastilla discreta con el capítulo y el porcentaje** que se actualiza al
  desplazarse y abre los controles al tocarla. El menú ⋮ trae **A− / A+** para
  el tamaño de letra, y la barra de selección usa botones grandes para
  subrayar cómodo. Arrastrar para seleccionar texto ya no pasa páginas por
  accidente.
- **Dos personalidades lofi.** *Papel* (claro): crema cálido con un amanecer
  de brillos durazno, cielo y lila, hoja casi blanca, tinta espresso y acento
  terracota vivo; esquinas redondas, cinta washi y sombras suaves. *Noche*
  (oscura): ciruela profundo con lucecitas y brillos tenues, acento durazno y
  la página también oscura. Las portadas usan terracota, azul empolvado,
  miel, malva, ciruela y violeta (sin verdes industriales).
- **Detalles prolijos.** Menús, panel lateral y barra de selección usan fondos
  sólidos para que el texto de la página no se transparente; los deslizadores
  de Ajustes comparten el pulgar redondo y el relleno acento de la barra de
  progreso; en el celular los botones miden 40 px, el panel no deja pestañas
  sueltas y los diálogos ocultan las indicaciones de teclado.
- **Justificación con criterio.** Al justificar, cada párrafo se mide después
  de maquetar: si algún espacio entre palabras se estira más de la cuenta
  (columna estrecha, letra muy grande, una palabra larga), ese párrafo pasa a
  alinearse a la izquierda; nunca verás huecos enormes entre palabras. Los
  bloques centrados, a la derecha o con saltos de línea del libro se respetan.
- **App de escritorio (Windows).** `release/OpenReader.exe` es la misma app
  empaquetada con Tauri: abre centrada y ajustada a la pantalla, la barra de
  título sigue a Papel/Noche y al título del libro, oculta los botones que solo
  tienen sentido en el navegador (Guardar offline y buscar actualización del
  service worker), usa la estantería compartida del servidor y no arrastra
  copias viejas de versiones anteriores.
- **Libros mal convertidos, reflotados.** Al cargar un libro se detectan las
  conversiones que parten cada línea impresa en un párrafo suelto (típico en
  FB2 de OCR): si las líneas tienen ancho parecido y muchas terminan a mitad
  de frase, se unen en párrafos reales, se reconstruyen las palabras cortadas
  con guion y se respeta el diálogo, los títulos, las pausas y las citas. Los
  libros con notas o marcadores conservan su estructura para no romper las
  marcas; la justificación inteligente sigue actuando sobre los párrafos
  reconstruidos.

## Empezar

```bash
npm install
npm run dev      # http://localhost:5177
```

```bash
npm run build    # dist/
npm run preview
npm test         # pruebas unitarias: almacenamiento, índice, exportación y respaldo
```

Requisitos: Node 20+.

## Cómo se guardan los datos

| Qué | Dónde | Por qué |
| --- | --- | --- |
| Notas, progreso y metadatos de cada libro | **IndexedDB** (`open-reader/books`) | sin el tope de 5 MB de localStorage |
| Ajustes e índice de la estantería | `localStorage` (`openreader.v1.*`) | son pequeños y se leen al arrancar |
| Archivo del libro (handle) | **IndexedDB** (`open-reader/handles`) | permite reabrirlo con un clic |
| El libro en sí | nunca se guarda | el lector solo lee el archivo |

1. Al abrir un archivo se calcula un identificador con SHA-256 de sus primeros
   4 MB más su tamaño.
2. Bajo ese id se guardan las anotaciones y la posición de lectura.
3. Los registros que quedaron en `localStorage` de versiones anteriores se
   migran a IndexedDB la primera vez que se abren.
4. **Ajustes → Datos** muestra cuánto ocupa el sitio (`navigator.storage.estimate`)
   y la app pide almacenamiento persistente para que el navegador no borre las
   notas cuando el disco se llene.
5. **Exportar `.eridu`** produce un JSON con todo, para mover las notas entre
   equipos o antes de limpiar los datos del navegador.

### Reabrir con un clic

Donde existe la File System Access API (Chrome, Edge, Opera) el lector usa
`showOpenFilePicker` y guarda el `FileSystemFileHandle`; al pulsar la tarjeta
solo pide permiso de lectura una vez. En Firefox y Safari cae al selector de
archivos clásico y el clic vuelve a abrir el diálogo.

## Atajos

| Tecla | Acción |
| --- | --- |
| `←` `→` / `PageUp` `PageDown` / `Espacio` | Pasar página |
| `Inicio` / `Fin` | Principio / final del libro |
| `Ctrl+F` | Buscar en el libro |
| `b` | Marcar la página actual |
| `f` | Pantalla completa |
| `t` | Cambiar tema |
| `Esc` | Cerrar el panel flotante |

## App de escritorio (Windows)

Ya hay un binario listo en el repo: **`release/OpenReader.exe`** (portable, sin
instalación, con el diseño lofi actual). Doble clic y abre el lector en su
propia ventana con WebView2.

Para reconstruirlo:

```bash
npm run app:build
```

Genera `src-tauri/target/release/open-reader.exe`, que es el que se copia a
`release/`. El workflow `.github/workflows/windows-app.yml` también lo compila en
cada tag `v*` y lo adjunta al release.

Requiere Rust y las Build Tools de Visual Studio **solo para compilar**. Para
usar el `.exe` no hace falta nada.

## Despliegue

El resultado es estático: sirve `dist/` con cualquier servidor. En `deploy/` hay
configuración para nginx, Caddy y Docker; el despliegue concreto en
`open-reader.eridu.top` está en [`deploy/eridu.md`](deploy/eridu.md).

```bash
docker build -t open-reader .
docker run -p 8080:80 open-reader
```

Actualizar el sitio en eridu (el NUC no aguanta `docker build`):

```bash
npm run build
scp -r dist atopnuc@192.168.1.100:/home/atopnuc/sitios/open-reader/
ssh atopnuc@192.168.1.100 'chmod -R a+rX ~/sitios/open-reader/dist'
```

### Seguridad: usa una CSP

Un EPUB puede traer JavaScript y se renderiza en un iframe del mismo origen.
Sin `Content-Security-Policy`, un libro malicioso podría ejecutar código en tu
página. `deploy/nginx.conf` y `deploy/Caddyfile` ya incluyen esta cabecera:

```
Content-Security-Policy: default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; frame-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'
```

`static.cloudflareinsights.com` está permitido en `script-src` porque Cloudflare
inyecta su beacon en el HTML proxificado; `connect-src` sigue en `'self'`.

## Apoyar el proyecto

[![Support on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/jdsalasca)

El pie de la portada tiene el botón **Apóyanos en Ko-fi**. El enlace se configura
en tiempo de compilación:

```bash
cp .env.example .env
# VITE_DONATE_URL=https://ko-fi.com/tu-usuario
npm run build
```

O se cambia directamente en `src/core/links.ts`. Sirve cualquier URL de donación:
Ko-fi, Buy Me a Coffee, GitHub Sponsors o PayPal.me.

> **Desde Colombia:** Ko-fi paga directo a tu **PayPal** (Ko-fi nunca retiene el
> dinero), y PayPal permite retirar a un banco colombiano. **Buy Me a Coffee ya
> no paga por PayPal**, solo por Stripe, que no opera en Colombia; por eso el
> botón usa Ko-fi.

## Estructura

```
src/
  core/        tipos, almacenamiento (IndexedDB), huella del libro, handles,
               exportación a Markdown, tarjeta de cita, CSS del libro y
               fábricas de anotaciones (sin React)
  i18n/        diccionarios es/en/zh y contexto
  viewer/      motor (useFoliate), estado de la sesión (ReaderContext) y el
               contrato de plugins con su registro
  features/    cada función del lector como plugin: índice, búsqueda, notas,
               resaltados, citas, marcadores y ajustes
  screens/     estantería y pantalla de lectura (barra, panel, pie)
  ui/          controles y diálogo reutilizables
  styles/      SCSS: tokens, base, shelf, reader, panels, gutter, popover, decor
  vendor/      foliate-js (MIT) con cuatro parches documentados
tests/         vitest: almacenamiento, índice, Markdown, handles, plugins
```

### Añadir una función al lector

Cada función es un plugin: un archivo que declara **qué aporta** al visor y en
qué hueco lo pone. No hay que tocar la pantalla de lectura.

```ts
// src/features/dictionary/plugin.tsx
export const dictionaryPlugin: ViewerPlugin = {
  id: 'dictionary',
  Overlay: DictionaryPopover, // UI flotante sobre la página
  Action: DictionaryButton,   // botón en la barra superior
  tab: { id: 'dictionary', label: 'tab.dictionary', Panel: DictionaryPanel },
  onKey: (store, event) => event.key === 'd' && (lookup(store), true),
}
```

Se añade a la lista de `src/viewer/plugins/index.ts` y aparece solo. Los plugins
leen el estado de la sesión con `useReader()` —libro, ubicación, selección,
anotaciones, ajustes— y no se conocen entre sí.

### Parches sobre foliate-js

El motor se copia tal cual en `src/vendor/foliate/` salvo cuatro cambios,
marcados con `patch (open-reader)`:

1. `fixed-layout.js` expone `index` y `overlayer` en `getContents()` y crea la
   capa de anotaciones dentro de la página. Sin esto no se puede resaltar un PDF.
2. `pdf.js` mantiene el documento a escala CSS y rasteriza solo el canvas a
   resolución de pantalla, para que selección y anotaciones compartan el mismo
   sistema de coordenadas. También sirve el visor como página única.
3. `pdf.js` resuelve sus recursos (`worker`, `cmaps`, `standard_fonts`) desde
   `public/pdfjs/`, que `scripts/copy-pdfjs-assets.mjs` rellena al instalar.
4. `paginator.js` ignora el gesto de pasar página mientras hay texto
   seleccionado o se está arrastrando una selección táctil, y no auto-pasa
   páginas al seleccionar con el dedo (solo con ratón). Sin esto, subrayar en
   el celular devolvía varias páginas.

## Límites conocidos

- El reflujo estructural de libros con líneas rotas no se aplica si el libro
  ya tiene notas o marcadores guardados, para no mover las marcas; en esos
  casos solo actúa la justificación inteligente.
- Sin DRM: los libros protegidos de tiendas no abren.
- Las notas son locales por navegador; no hay sincronización entre dispositivos
  (el `.eridu` es el puente).
- En PDF la selección depende de la capa de texto que traiga el archivo; un PDF
  escaneado sin OCR no se puede resaltar.
- La búsqueda dentro del libro no está disponible en PDF.
- La optimización al compartir solo recomprime EPUB, CBZ y FB2; PDF, MOBI y
  AZW3 se suben sin tocar y las imágenes PNG de los CBZ no se recomprimen.
- La exportación a PDF usa IBM Plex Serif (OFL): cubre alfabetos latinos, griego
  y cirílico. Los libros en chino, árabe, hebreo o con emoji muestran un aviso y
  se descargan en su formato original.

## Licencia

MIT. Las dependencias conservan su licencia; ver `THIRD-PARTY.md`.
