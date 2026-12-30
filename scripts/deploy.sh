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
ssh "$HOST" "rm -rf ~/$DEST/dist.new && mkdir -p ~/$DEST/api ~/$DEST/shared"
scp -r -q dist "$HOST:~/$DEST/dist.new"
scp -q server/server.mjs "$HOST:~/$DEST/api/server.mjs"
scp -q deploy/nginx.conf "$HOST:~/$DEST/deploy/nginx.conf"
ssh "$HOST" "cd ~/$DEST && cp -a dist.new/. dist/ && rm -f dist/pdfjs/pdf.worker.mjs && chmod -R a+rX dist && rm -rf dist.new"

# Estantería compartida: API node en la misma red que nginx, y recarga del proxy.
ssh "$HOST" '
  set -e
  sudo docker network inspect open-reader-net >/dev/null 2>&1 || sudo docker network create open-reader-net >/dev/null
  sudo docker network connect open-reader-net open-reader 2>/dev/null || true
  sudo docker rm -f open-reader-api >/dev/null 2>&1 || true
  sudo docker run -d --name open-reader-api --restart unless-stopped \
    --network open-reader-net \
    -v /home/atopnuc/sitios/open-reader/api:/app:ro \
    -v /home/atopnuc/sitios/open-reader/shared:/data \
    -e DATA_DIR=/data -e PORT=3000 -e HOST=0.0.0.0 -e MAX_BYTES=20971520 -e MAX_ITEMS=10 \
    --health-cmd "wget -q -O /dev/null http://127.0.0.1:3000/api/books || exit 1" \
    --health-interval 30s --health-retries 3 \
    node:22-alpine node /app/server.mjs >/dev/null
  sudo docker exec open-reader nginx -t >/dev/null
  sudo docker exec open-reader nginx -s reload
'

status=$(curl -s -o /dev/null -w '%{http_code}' "$URL")
[ "$status" = "200" ] || { echo "el sitio respondió $status"; exit 1; }
curl -sSI "$URL" | grep -qi '^content-security-policy:' || { echo "falta la CSP"; exit 1; }
api=$(curl -s -o /dev/null -w '%{http_code}' "$URL/api/books")
[ "$api" = "200" ] || { echo "la API respondió $api"; exit 1; }

echo "publicado en $URL ($status con CSP, API $api)"
