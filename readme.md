# Slopium

A FastAPI + Postgres room-code guessing game with a Next.js client in `web/`. Players register, join a lobby, and submit one guess per round (**friend mode** is the graded demo path).

**Live demo:** [https://slopium.jesspipeline.com](https://slopium.jesspipeline.com)  
**API:** [https://api.slopium.jesspipeline.com](https://api.slopium.jesspipeline.com) (`/health`, `/docs`)  
**Repo:** [https://github.com/emilioece/slopium](https://github.com/emilioece/slopium)

Docs: [API.md](API.md) · [docs/design.md](docs/design.md) · [docs/slides.md](docs/slides.md) · [docs/ERD.png](docs/ERD.png)

## Partners / contributions

ERD and table reduction were done **together**. Table ownership (DDL / constraints / seed for that half) is separate from endpoint ownership — endpoints are split half and half **without** tying routes to who owns the tables. See [API.md](API.md) and [docs/design.md](docs/design.md).

| Partner | Tables (DDL / constraints / seed) | Endpoints |
|---|---|---|
| **Emilio Lopez** | Users, Topics, Questions, Answers | `/users`, `/login`, start, round, guesses, advance, scores |
| **Ivan Esparza** | Lobby, LobbyUsers, LobbyQuestions, Guesses | create/join/get lobby, leave, settings, restart, members |

**Emilio Lopez:** Ivan and I did the ERD together. I owned Users / Topics / Questions / Answers on the schema side, and half the endpoints (register, login, start, round, guesses, advance, scores). I also built the scoring. Instead of only checking exact strings, we score guesses with embeddings (`thenlper/gte-base`) from work I did around CS 575, so close answers can still get points. Exact matches still count as 100. We didn’t fine-tune the model for the game because the simple text cleanup handled typos/plurals better for what we needed.

**Ivan Esparza:** Worked on the ERD with Emilio. Owned Lobby / LobbyUsers / LobbyQuestions / Guesses for DDL and seed, plus the other half of the endpoints (create/join/leave lobby, settings, restart, members). He led the Next.js frontend; we both poked at settings and play UI so everything goes through the API.

## Database setup (PostgreSQL)

Credentials live in `.env` (copy from `.env.example`). The app connects as the limited **`app`** role, not as a Postgres admin.

### Option A — SQL scripts (submission path)

```text
# 1) Start Postgres (Docker example publishes 5433)
docker compose up -d

# 2) As a maintenance user, create the limited role + CONNECT
psql -U postgres -f sql/01_role.sql

# 3) DDL + friend-mode seed + grants (database name: app)
psql -U postgres -d app -f sql/schema.sql
psql -U postgres -d app -f sql/seed.sql
psql -U postgres -d app -f sql/02_grants.sql
```

Seeded users: `alice`, `bob`, `cara` — password **`demo-password`** (bcrypt in the database). Professor-mode Q&A was **not** used for this submission; friend mode is the product demo.

### Option B — Docker Compose defaults

`docker compose up -d` creates user/database `app` / `app`. Then apply schema + seed as above (or use the Python helpers below for local iteration).

### Local PostgreSQL without Docker

```sql
CREATE DATABASE app;
-- then run sql/01_role.sql, schema.sql, seed.sql, 02_grants.sql
```

For **pytest** only, a role that can `CREATEDB` is convenient; production/demo should keep the limited grants from `02_grants.sql`.

### Python helpers (optional)

```text
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m scripts.apply_schema
```

`scripts.load_demo` loads an optional professor bank; it is **not required** for the friend-mode demo.

## Run the app

```text
# API
.venv\Scripts\python -m uvicorn app.main:app --port 8000

# Web (separate terminal)
cd web
cp .env.example .env.local
npm install
npm run dev
```

Open http://127.0.0.1:3000 (UI) and http://127.0.0.1:8000/docs (API).

Typical friend-mode flow: register/login → create/join lobby → host `PATCH` settings → `POST .../start` with `{"mode":"friend"}` → target answers → others guess → host advance → scores.

## Security

- SQL is **parameterized** (`%s` + values); user input is never pasted into SQL text.
- Passwords are **bcrypt** salted hashes.
- Runtime DB user is the limited **`app`** role (see `sql/01_role.sql` / `02_grants.sql`).
- Secrets stay in **`.env`** / `.env.example` templates — not hard-coded in source.

## Tests

```text
.venv\Scripts\python -m pytest
```
