#!/usr/bin/env bash
# =====================================================================
# Move the whole database from Neon to Postgres on this server: every
# organisation, evaluation account, form, request, campaign and log.
# Run it on the droplet, as root, from the app's folder (it needs db/ and
# node_modules for the last step). Neon is only read; nothing there changes.
#
#   NEON_URL='postgres://...neon.tech/neondb?sslmode=require' \
#   AMS_DB_PASSWORD='a long random password' \
#   bash scripts/neon-to-droplet.sh
#
# Or restore a dump taken earlier (pg_dump --format=custom --no-owner
# --no-privileges): DUMP_FILE=/path/to/ams.dump in place of NEON_URL.
#
# NEON_URL is the DIRECT string (the host WITHOUT -pooler): DIRECT_URL in
# the old .env. Afterwards set, in the app's .env,
#   DATABASE_URL=postgres://ams:<AMS_DB_PASSWORD>@127.0.0.1:5432/ams
# and remove DIRECT_URL. A database on 127.0.0.1 is reached without TLS.
# =====================================================================
set -euo pipefail
NEON_URL="${NEON_URL:-}"
DUMP_FILE="${DUMP_FILE:-}"
if [ -z "$NEON_URL" ] && [ -z "$DUMP_FILE" ]; then
  echo "set NEON_URL (copy live from Neon) or DUMP_FILE (restore a dump taken earlier)" >&2
  exit 1
fi
: "${AMS_DB_PASSWORD:?set AMS_DB_PASSWORD for the new database user}"

# 1. Postgres 18, the version Neon runs (a dump restores into the same or newer).
if ! command -v /usr/lib/postgresql/18/bin/pg_dump >/dev/null; then
  apt-get update -y
  apt-get install -y curl ca-certificates postgresql-common
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
  apt-get install -y postgresql-18
fi
PGBIN=/usr/lib/postgresql/18/bin

# 2. The database, its owner, and the unprivileged role the app switches to
#    for every request (row security is written against app_api).
sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
do \$\$ begin
  if not exists (select 1 from pg_roles where rolname = 'ams') then
    create role ams login password '${AMS_DB_PASSWORD}';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'app_api') then
    create role app_api nologin;
  end if;
end \$\$;
-- As Neon's owner is: the migrations write across organisations, past
-- row security. Requests never do: each one switches to app_api first.
alter role ams bypassrls createrole;
grant app_api to ams;
SQL
if ! sudo -u postgres psql -tAc "select 1 from pg_database where datname = 'ams'" | grep -q 1; then
  sudo -u postgres createdb -O ams ams
else
  echo "Database ams already exists: refusing to restore over it. Drop it first if you mean to start again." >&2
  exit 1
fi
LOCAL="postgres://ams:${AMS_DB_PASSWORD}@127.0.0.1:5432/ams"

# 3. Copy. Owners and grants are left behind (Neon's roles do not exist
#    here); step 4 grants app_api again.
if [ -n "$DUMP_FILE" ]; then
  DUMP="$DUMP_FILE"
else
  DUMP="/root/ams-neon-$(date -u +%Y%m%dT%H%M%SZ).dump"
  "$PGBIN/pg_dump" "$NEON_URL" --format=custom --no-owner --no-privileges --file="$DUMP"
  echo "Dumped to $DUMP ($(du -h "$DUMP" | cut -f1)). Keep it: it is the backup."
fi
"$PGBIN/pg_restore" --no-owner --no-privileges --exit-on-error --dbname="$LOCAL" "$DUMP"

# 4. The migrations again: they are idempotent, and they re-grant app_api
#    its access and make ams a member of it.
DATABASE_URL="$LOCAL" node scripts/db-apply.mjs

# 5. Count what arrived.
psql "$LOCAL" -c "select (select count(*) from public.tenants) organisations,
  (select count(*) from public.app_users) accounts, (select count(*) from public.form_templates) forms,
  (select count(*) from public.form_submissions) requests, (select count(*) from public.campaigns) campaigns"
echo "Done. Point DATABASE_URL at $LOCAL (with the password), drop DIRECT_URL, restart the app."
