#!/usr/bin/env bash
# Pasa los datos del Supabase antiguo de TFT Atlas a PocketBase. Se usa una sola vez,
# después de bash scripts/deploy.sh. PocketBase anota la importación como aplicada:
# si se vuelve a lanzar no importa nada (y la comparación de totales avisará si Supabase
# ha cambiado desde entonces). La importación en sí no duplica lo que ya existe.
#
# Todo ocurre dentro del servidor: los datos (emails incluidos) no pasan por este equipo.
# 1. Exporta usuarios (con su cuenta de Discord), comps y «me gusta» a un JSON en pb_data/import.
# 2. Lo importa con pocketbase/pb_import/1795900000_import_supabase.js.
# 3. Compara los totales de las dos bases de datos y borra el JSON.
set -euo pipefail

HOST="root@157.173.118.13"
cd "$(dirname "$0")/.."

ssh "$HOST" bash -s <<'REMOTE_SCRIPT'
set -euo pipefail
DB=supabase-db-drxma46gn2j9jfyocq4t0vza
PB=tft-atlas-pocketbase
DIR=/opt/tft-atlas/pb_data/import
FILE=$DIR/supabase.json
umask 077
mkdir -p "$DIR"
trap 'rm -f "$FILE"' EXIT

echo "Exportando de Supabase..."
docker exec -i "$DB" psql -U supabase_admin -d postgres -At -v ON_ERROR_STOP=1 > "$FILE" <<'SQL'
select json_build_object(
  'users', (select coalesce(json_agg(json_build_object(
      'id', u.id,
      'email', u.email,
      'name', coalesce(u.raw_user_meta_data->>'display_name', u.raw_user_meta_data->>'full_name',
                       u.raw_user_meta_data->>'name', u.raw_user_meta_data->>'user_name', ''),
      'created_at', u.created_at,
      'identities', (select coalesce(json_agg(json_build_object('provider', i.provider, 'provider_id', i.provider_id)), '[]')
                     from auth.identities i where i.user_id = u.id)
    )), '[]') from auth.users u),
  'comps', (select coalesce(json_agg(c), '[]') from public.comps c),
  'likes', (select coalesce(json_agg(l), '[]') from public.comp_likes l)
);
SQL

echo "Importando en PocketBase..."
docker exec "$PB" /pb/pocketbase migrate up --dir=/pb/pb_data --migrationsDir=/pb/pb_import --hooksDir=/pb/pb_hooks

echo "Comparando totales..."
OLD=$(docker exec "$DB" psql -U supabase_admin -d postgres -At -F' ' -c \
  "select (select count(*) from auth.users), (select count(*) from public.comps), (select count(*) from public.comps where is_public), (select count(*) from public.comp_likes), (select coalesce(sum(likes),0) from public.comps)")
NEW=$(python3 -c '
import sqlite3
db = sqlite3.connect("file:/opt/tft-atlas/pb_data/data.db?mode=ro", uri=True)
q = lambda s: db.execute(s).fetchone()[0]
print(q("select count(*) from users"), q("select count(*) from comps"), q("select count(*) from comps where is_public"),
      q("select count(*) from comp_likes"), q("select coalesce(sum(likes),0) from comps"))
')
echo "  Supabase   (usuarios comps públicas me_gusta contador): $OLD"
echo "  PocketBase (usuarios comps públicas me_gusta contador): $NEW"
LINKED=$(python3 -c '
import sqlite3
db = sqlite3.connect("file:/opt/tft-atlas/pb_data/data.db?mode=ro", uri=True)
print(db.execute("select count(*) from _externalAuths where provider = '"'"'discord'"'"'").fetchone()[0])
')
echo "  Cuentas de Discord vinculadas: $LINKED"
[ "$OLD" = "$NEW" ] && echo "Los totales coinciden." || { echo "Los totales NO coinciden." >&2; exit 1; }
REMOTE_SCRIPT
