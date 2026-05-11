#!/usr/bin/env bash
set -euo pipefail

MIGRATIONS_DIR="${MIGRATIONS_DIR:-postgres/deploy-migrations}"
DATABASE_URL="${DATABASE_URL:-}"

if [[ -z "$DATABASE_URL" ]]; then
  echo "DATABASE_URL is required" >&2
  exit 1
fi

if [[ ! -d "$MIGRATIONS_DIR" ]]; then
  echo "MIGRATIONS_DIR does not exist: $MIGRATIONS_DIR" >&2
  exit 1
fi

if ! command -v psql >/dev/null 2>&1; then
  echo "psql is required to run migrations" >&2
  exit 1
fi

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE IF NOT EXISTS schema_migrations (
  id bigserial PRIMARY KEY,
  filename text UNIQUE NOT NULL,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS id bigserial;
ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS filename text;
ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text;
ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS applied_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'schema_migrations'
      AND column_name = 'version'
  ) THEN
    UPDATE schema_migrations
    SET filename = version
    WHERE filename IS NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM schema_migrations
    WHERE filename IS NULL OR checksum IS NULL
  ) THEN
    RAISE EXCEPTION 'schema_migrations contains rows missing filename or checksum';
  END IF;
END $$;

ALTER TABLE schema_migrations ALTER COLUMN filename SET NOT NULL;
ALTER TABLE schema_migrations ALTER COLUMN checksum SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS schema_migrations_filename_key
  ON schema_migrations (filename);
SQL

shopt -s nullglob
mapfile -t migration_files < <(find "$MIGRATIONS_DIR" -maxdepth 1 -type f -name '*.sql' | sort)
has_version_column="$(
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -At <<'SQL'
SELECT EXISTS (
  SELECT 1
  FROM information_schema.columns
  WHERE table_name = 'schema_migrations'
    AND column_name = 'version'
);
SQL
)"

if [[ "${#migration_files[@]}" -eq 0 ]]; then
  echo "No migration files found in $MIGRATIONS_DIR"
  exit 0
fi

for migration_file in "${migration_files[@]}"; do
  filename="$(basename "$migration_file")"
  checksum="$(sha256sum "$migration_file" | awk '{print $1}')"
  applied_checksum="$(
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v filename="$filename" -At <<'SQL'
SELECT checksum FROM schema_migrations WHERE filename = :'filename';
SQL
  )"

  if [[ -n "$applied_checksum" ]]; then
    if [[ "$applied_checksum" != "$checksum" ]]; then
      echo "Migration $filename was changed after being applied" >&2
      exit 1
    fi
    echo "Skipping already-applied migration: $filename"
    continue
  fi

  echo "Applying migration: $filename"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$migration_file"
  if [[ "$has_version_column" == "t" ]]; then
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v filename="$filename" -v checksum="$checksum" <<'SQL'
INSERT INTO schema_migrations (version, filename, checksum) VALUES (:'filename', :'filename', :'checksum');
SQL
  else
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v filename="$filename" -v checksum="$checksum" <<'SQL'
INSERT INTO schema_migrations (filename, checksum) VALUES (:'filename', :'checksum');
SQL
  fi
done

echo "Schema migrations complete"
