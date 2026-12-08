#!/usr/bin/env bash
# Despliega TFT Atlas en el VPS: PocketBase (compose, migraciones, hooks) y la web compilada.
# Uso: bash scripts/deploy.sh            (todo)
#      bash scripts/deploy.sh web        (solo la web)
#
# No toca otros servicios del servidor ni los datos (pb_data).
set -euo pipefail

HOST="root@157.173.118.13"
REMOTE="/opt/tft-atlas"
URL="https://tft.aventrama.com"
NEIGHBOURS="https://lifeline.aventrama.com/api/health https://trivela-api.aventrama.com/api/health"
# Solo mientras exista el Supabase antiguo: de ahí salen las claves de Discord la primera vez.
OLD_AUTH="supabase-auth-drxma46gn2j9jfyocq4t0vza"
cd "$(dirname "$0")/.."

if [ "${1:-all}" != "web" ]; then
  echo "Subiendo PocketBase a $REMOTE..."
  ssh "$HOST" "mkdir -p $REMOTE/pb_data $REMOTE/pb_public $REMOTE/pb_migrations $REMOTE/pb_hooks $REMOTE/pb_import \
    && touch $REMOTE/.env && chmod 600 $REMOTE/.env"

  # Claves de Discord: se copian una sola vez, dentro del servidor, del Supabase antiguo al .env.
  # Nunca pasan por la pantalla ni por git. Si ya están (o Supabase ya no existe), no se hace nada.
  ssh "$HOST" "grep -q '^DISCORD_CLIENT_ID=' $REMOTE/.env || ! docker inspect $OLD_AUTH >/dev/null 2>&1 || \
    docker exec $OLD_AUTH sh -c 'printf \"DISCORD_CLIENT_ID=%s\nDISCORD_CLIENT_SECRET=%s\n\" \"\$GOTRUE_EXTERNAL_DISCORD_CLIENT_ID\" \"\$GOTRUE_EXTERNAL_DISCORD_SECRET\"' >> $REMOTE/.env"
  ssh "$HOST" "grep -q '^DISCORD_CLIENT_ID=.' $REMOTE/.env" && echo "Claves de Discord en $REMOTE/.env." \
    || echo "AVISO: sin claves de Discord en $REMOTE/.env; el inicio de sesión con Discord no funcionará." >&2

  # Se reemplazan migraciones, hooks e importación enteros para no dejar archivos viejos.
  ssh "$HOST" "find $REMOTE/pb_migrations $REMOTE/pb_hooks $REMOTE/pb_import -mindepth 1 -delete"
  tar -C pocketbase -cf - Dockerfile docker-compose.yml pb_migrations pb_hooks pb_import | ssh "$HOST" "tar -C $REMOTE -xf -"

  echo "Arrancando el contenedor..."
  # Las migraciones se aplican al arrancar: se reinicia aunque la imagen no cambie.
  ssh "$HOST" "cd $REMOTE && docker compose up -d --build && docker restart tft-atlas-pocketbase >/dev/null"

  # Cuenta de administración del panel (/_/): se crea una vez; la contraseña solo vive en el servidor.
  ssh "$HOST" "test -s $REMOTE/superuser.txt || { umask 077; PASS=\$(openssl rand -base64 30 | tr -d '/+=' | cut -c1-32); \
    sleep 3; docker exec tft-atlas-pocketbase /pb/pocketbase superuser upsert admin@tft.aventrama.com \"\$PASS\" --dir=/pb/pb_data >/dev/null \
    && printf 'Panel: %s/_/\nEmail: admin@tft.aventrama.com\nContraseña: %s\n' '$URL' \"\$PASS\" > $REMOTE/superuser.txt \
    && echo 'Cuenta del panel creada (datos en $REMOTE/superuser.txt).'; }"
fi

echo "Compilando la web..."
npm run build
echo "Subiendo la web..."
tar -C dist -cf - . | ssh "$HOST" "find $REMOTE/pb_public -mindepth 1 -delete && tar -C $REMOTE/pb_public -xf -"

echo "Comprobando..."
for _ in $(seq 1 30); do
  curl -fs "$URL/api/health" >/dev/null && break
  sleep 2
done
curl -fs "$URL/api/health" >/dev/null && echo "TFT Atlas responde: $URL" || {
  echo "TFT Atlas no responde. Registros:" >&2
  ssh "$HOST" "docker logs --tail 40 tft-atlas-pocketbase" >&2
  exit 1
}
for n in $NEIGHBOURS; do
  curl -fs "$n" >/dev/null && echo "Sigue respondiendo: $n" || {
    echo "AVISO: no responde $n. Revisar." >&2
    exit 1
  }
done
