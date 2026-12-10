#!/bin/sh
# Back up / restore the system's data: the PostgreSQL database and the uploaded files.
# Runs inside the "data" service of docker-compose.yml, so the same commands work on Windows and Linux:
#
#   docker compose run --rm data backup             -> backups/ced-YYYYMMDD-HHMMSS.tar.gz
#   docker compose run --rm data list
#   docker compose stop api worker
#   docker compose run --rm data restore <file>     (a file in backups/; current data is backed up first)
#   docker compose up -d                            (the API brings an older backup up to the current schema)
#
# AI models are not included: a new machine downloads them again.
set -eu

BACKUPS=/backups
UPLOADS=/data/uploads
stamp=$(date +%Y%m%d-%H%M%S)

backup() {
  name=$1
  out=$(mktemp -d)  # not "work": restore() calls this, and sh has no local variables
  pg_dump --format=custom --no-owner --file="$out/db.dump"
  psql -Atc "select version_num from alembic_version" > "$out/schema.txt" 2>/dev/null || true
  tar -C "$UPLOADS" -cf "$out/uploads.tar" .
  tar -C "$out" -czf "$BACKUPS/$name.tar.gz" db.dump uploads.tar schema.txt
  rm -rf "$out"
  echo "Saved backups/$name.tar.gz ($(du -h "$BACKUPS/$name.tar.gz" | cut -f1))"
}

restore() {
  file="$BACKUPS/$(basename "$1")"
  if [ ! -f "$file" ]; then
    echo "Not found: backups/$(basename "$1")  (put the file in the backups folder)" >&2
    exit 1
  fi
  others=$(psql -Atc "select count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()")
  if [ "$others" != "0" ]; then
    echo "The database is in use. Stop the system first:  docker compose stop api worker" >&2
    exit 1
  fi
  work=$(mktemp -d)
  tar -C "$work" -xzf "$file"
  if [ ! -f "$work/db.dump" ] || [ ! -f "$work/uploads.tar" ]; then
    echo "Not a backup made by this script: $(basename "$file")" >&2
    exit 1
  fi
  if ! pg_restore --list "$work/db.dump" > /dev/null; then
    echo "The database dump in $(basename "$file") cannot be read" >&2
    exit 1
  fi
  echo "Keeping the current data first:"
  backup "before-restore-$stamp"

  psql -q -v ON_ERROR_STOP=1 -c "drop schema public cascade; create schema public;"
  pg_restore --no-owner --exit-on-error --single-transaction --dbname="$PGDATABASE" "$work/db.dump"
  find "$UPLOADS" -mindepth 1 -delete
  tar -C "$UPLOADS" -xf "$work/uploads.tar"
  schema=$(cat "$work/schema.txt" 2>/dev/null || true)
  rm -rf "$work"
  echo "Restored $(basename "$file")${schema:+ (database schema $schema)}."
  echo "Start the system again:  docker compose up -d"
}

case "${1:-}" in
  backup) backup "ced-$stamp" ;;
  restore)
    [ -n "${2:-}" ] || { echo "Usage: docker compose run --rm data restore <file in backups/>" >&2; exit 1; }
    restore "$2" ;;
  list) ls -lh "$BACKUPS" | tail -n +2 ;;
  *)
    echo "Usage: docker compose run --rm data backup | list | restore <file>" >&2
    exit 1 ;;
esac
