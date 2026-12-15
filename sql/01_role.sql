-- Limited application role for Slopium (not a Postgres superuser / admin).
--
-- Run as a maintenance user (e.g. postgres):
--   1) psql -f sql/01_role.sql          (this file: create role + CONNECT)
--   2) psql -d app -f sql/schema.sql
--   3) psql -d app -f sql/seed.sql
--   4) psql -d app -f sql/02_grants.sql
--
-- App runtime uses DATABASE_URL with this role (see .env.example).

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app') THEN
        CREATE ROLE app LOGIN PASSWORD 'app';
    END IF;
END
$$;

-- Assumes database "app" already exists (docker-compose creates it).
-- Manual create: CREATE DATABASE app;
GRANT CONNECT ON DATABASE app TO app;
