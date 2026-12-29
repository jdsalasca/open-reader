#!/usr/bin/env bash
# Publica dist/ en el NUC. El sitio se sirve desde ~/sitios/open-reader/dist,
# que es un bind mount del contenedor: NUNCA se borra esa carpeta, se copia
# encima. Borrarla deja el sitio en 403 hasta reiniciar el contenedor.
set -euo pipefail

HOST=${HOST:-atopnuc@192.168.1.100}
DEST=${DEST:-sitios/open-reader}
URL=${URL:-https://open-reader.eridu.top}

npm run build

# Un dist.new viejo hace que scp anide el build en dist.new/dist y deje el
# index.html anterior publicado sin avisar.
ssh "$HOST" "rm -rf ~/$DEST/dist.new"
scp -r -q dist "$HOST:~/$DEST/dist.new"
ssh "$HOST" "cd ~/$DEST && cp -a dist.new/. dist/ && rm -f dist/pdfjs/pdf.worker.mjs && chmod -R a+rX dist && rm -rf dist.new"

status=$(curl -s -o /dev/null -w '%{http_code}' "$URL")
[ "$status" = "200" ] || { echo "el sitio respondió $status"; exit 1; }
curl -sSI "$URL" | grep -qi '^content-security-policy:' || { echo "falta la CSP"; exit 1; }

echo "publicado en $URL ($status con CSP)"
