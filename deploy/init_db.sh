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
from pathlib import Path

import psycopg
from psycopg import ClientCursor

from scripts.apply_schema import apply_schema
from scripts.load_demo import load_demo

# Container WORKDIR is the repo root (see Dockerfile).
alter_path = Path("sql/alter_lobby_settings.sql")

url = os.environ["DATABASE_URL"]
with psycopg.connect(url, cursor_factory=ClientCursor) as conn:
    row = conn.execute("SELECT to_regclass('public.users')").fetchone()
    if row is None or row[0] is None:
        print("applying schema...")
        apply_schema(conn)
    else:
        print("schema already present; applying lobby settings alter if needed")
        conn.execute(alter_path.read_text(encoding="utf-8"))
    print("loading demo...")
    load_demo(conn)
print("init complete")
PY
