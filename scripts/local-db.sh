#!/usr/bin/env bash
# PostgreSQL LOCAL para desenvolvimento e testes (nunca o Neon).
# Uso: pnpm db:local [start|stop|reset]
# Cria o cluster em .local-db/, aplica as migrations como superusuário local (o "dono")
# e define senhas de desenvolvimento para app_auth e app_runtime.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
DATA="$ROOT/.local-db/data"
PORT="${LOCAL_DB_PORT:-54329}"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
DEV_PASSWORD="local-dev-only"
cmd="${1:-start}"

run() { if [ "$(id -u)" = "0" ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }

stop() { [ -f "$DATA/postmaster.pid" ] && run "'$PGBIN/pg_ctl' -D '$DATA' -m fast stop" || true; }

if [ "$cmd" = "stop" ]; then stop; exit 0; fi
if [ "$cmd" = "reset" ]; then stop; rm -rf "$ROOT/.local-db"; fi

if [ ! -d "$DATA" ]; then
  mkdir -p "$ROOT/.local-db"
  [ "$(id -u)" = "0" ] && chown postgres "$ROOT/.local-db"
  run "'$PGBIN/initdb' -D '$DATA' -U postgres --auth=trust --encoding=UTF8 --locale=C.UTF-8 >/dev/null"
  FRESH=1
fi
if ! run "'$PGBIN/pg_ctl' -D '$DATA' status" >/dev/null 2>&1; then
  run "'$PGBIN/pg_ctl' -D '$DATA' -l '$ROOT/.local-db/postgres.log' -o '-p $PORT -k /tmp' -w start" >/dev/null
fi

OWNER_URL="postgresql://postgres@localhost:$PORT/app"
if [ "${FRESH:-0}" = "1" ]; then
  psql "postgresql://postgres@localhost:$PORT/postgres" -qc "CREATE DATABASE app"
fi
DATABASE_URL_MIGRATION="$OWNER_URL" pnpm --filter @app/db exec prisma migrate deploy >/dev/null
psql "$OWNER_URL" -qc "ALTER ROLE app_auth PASSWORD '$DEV_PASSWORD'; ALTER ROLE app_runtime PASSWORD '$DEV_PASSWORD';"
# no cluster local o 'trust' vale para todos; exija senha dos papéis da aplicação
HBA="$DATA/pg_hba.conf"
if ! grep -q "app_runtime" "$HBA"; then
  run "sed -i '1i host all app_auth,app_runtime 127.0.0.1/32 scram-sha-256\nhost all app_auth,app_runtime ::1/128 scram-sha-256' '$HBA'"
  run "'$PGBIN/pg_ctl' -D '$DATA' reload" >/dev/null
fi
echo "PostgreSQL local pronto na porta $PORT (banco 'app')."
echo "  DATABASE_URL_MIGRATION=$OWNER_URL"
echo "  DATABASE_URL_AUTH=postgresql://app_auth:$DEV_PASSWORD@localhost:$PORT/app"
echo "  DATABASE_URL_APP=postgresql://app_runtime:$DEV_PASSWORD@localhost:$PORT/app"
