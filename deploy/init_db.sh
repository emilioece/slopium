#!/bin/sh
set -eu

echo "waiting for postgres..."
python - <<'PY'
import os
import time

import psycopg

url = os.environ["DATABASE_URL"]
for attempt in range(60):
    try:
        with psycopg.connect(url) as conn:
            conn.execute("SELECT 1")
        break
    except Exception:
        if attempt == 59:
            raise
        time.sleep(1)
else:
    raise SystemExit("postgres never became ready")
print("postgres is up")
PY

python - <<'PY'
import os

import psycopg
from psycopg import ClientCursor

from scripts.apply_schema import apply_schema
from scripts.load_demo import load_demo

url = os.environ["DATABASE_URL"]
with psycopg.connect(url, cursor_factory=ClientCursor) as conn:
    row = conn.execute("SELECT to_regclass('public.users')").fetchone()
    if row is None or row[0] is None:
        print("applying schema...")
        apply_schema(conn)
    else:
        print("schema already present; skipping apply_schema")
        # Drop leftover optional column from early schema drafts.
        conn.execute("ALTER TABLE Users DROP COLUMN IF EXISTS date_of_birth")
        conn.commit()
    print("loading demo...")
    load_demo(conn)
print("init complete")
PY
