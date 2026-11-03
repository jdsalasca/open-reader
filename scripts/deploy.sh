#!/usr/bin/env bash
# Publica dist/ en el NUC. El sitio se sirve desde ~/sitios/open-reader/dist,
# que es un bind mount del contenedor: NUNCA se borra esa carpeta, se copia
# encima. Borrarla deja el sitio en 403 hasta reiniciar el contenedor.
set -euo pipefail

HOST=${HOST:-atopnuc@192.168.1.100}
DEST=${DEST:-sitios/open-reader}

npm run build

# El servidor devuelve application/octet-stream para .mjs y el navegador
# rechaza el módulo: por eso el worker de pdf.js se publica como .js.
scp -r -q dist "$HOST:~/$DEST/dist.new"
ssh "$HOST" "cd ~/$DEST && cp -a dist.new/. dist/ && rm -f dist/pdfjs/pdf.worker.mjs && chmod -R a+rX dist && rm -rf dist.new"

echo "publicado en https://open-reader.eridu.top"
