# Slopium

A FastAPI + Postgres room-code guessing game with a Next.js client in `web/`. Players register, join a lobby, and submit one guess per round.

## Setup

PostgreSQL has to be running before the schema is applied. Create a virtualenv, install the requirements, apply the schema, and load the demo.

The app reads `.env` from the project root when it starts. Shell environment variables take precedence. Copy `.env.example` to `.env` to change the database URL or `JWT_SECRET`.

The sample URL is `postgresql://app:app@localhost:5433/app`. Port 5433 matches Docker Compose. A PostgreSQL install on Windows usually listens on port 5432, so change the port in `.env` when you use that server. Set the same host, user, and password on `DATABASE_URL`, `TEST_DATABASE_URL`, and `ADMIN_DATABASE_URL`. `ADMIN_DATABASE_URL` uses the `postgres` maintenance database.

### Local PostgreSQL

Create a user that can create databases (the tests create `app_test`) and a database for the app:

```sql
CREATE USER app WITH PASSWORD 'app' CREATEDB;
CREATE DATABASE app OWNER app;
```

### Docker Compose

Optional. Requires Docker. This starts PostgreSQL 16 and publishes it on port 5433 with user `app`, password `app`, and database `app`:

```text
docker compose up -d
```

### Python

```text
python -m venv .venv
```

Windows:

```text
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m scripts.apply_schema
.venv\Scripts\python -m scripts.load_demo
```

macOS or Linux:

```text
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m scripts.apply_schema
.venv/bin/python -m scripts.load_demo
```

`apply_schema` runs `sql/schema.sql` and expects empty tables, so run it once on a new database. `load_demo` is safe to run again. It creates the user `professor` with password `demo-password` when that username is new, then stores that user's answers. Load the demo before starting a lobby. If `professor` already exists, the existing password is left as it is and the answers are attached to that user.

### Web

```text
cd web
cp .env.example .env.local
npm install
npm run dev
```

## Run

Windows:

```text
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

macOS or Linux:

```text
.venv/bin/python -m uvicorn app.main:app --port 8000
```

Open http://127.0.0.1:8000/docs. http://127.0.0.1:8000/ redirects there.

1. Register two users with `POST /users`. A password is 8 to 72 characters and at most 72 bytes. It is stored as a hash. `date_of_birth` is optional and is not used in scoring.
2. Log each user in with `POST /login`. Send the token on later requests as `Authorization: Bearer <token>`. A missing token gets 403. An invalid token gets 401. Tokens expire after 12 hours.
3. Create a lobby as the host with `POST /lobbies`. The response includes an 8-character room code. The host is a member. Defaults are `round_seconds=10` and `max_rounds=5`.
4. Join as the other user with `POST /lobbies/join` and `{"room_code": "<code>"}`. The lobby has to still be `waiting`. Joining again returns the same lobby.
5. Optionally set host options with `PATCH /lobbies/{id}/settings` and `{"max_rounds": 1..20}` while still `waiting`. Timers are fixed: **10s** for the target to answer, **15s** for everyone else to guess.
6. Read `GET /lobbies/{id}/members` as a member. Each row is a username, whether they are the host, and when they joined. Scores are not included.
7. Start the lobby as the host with `POST /lobbies/{id}/start`. This schedules up to `max_rounds` questions. `scripts.load_demo` is one way to load the professor set.
8. Read `GET /lobbies/{id}/round`. The response includes `answer_seconds` (10), `guess_seconds` (15), and `round_seconds` for the active phase.
9. Submit with `POST /lobbies/{id}/guesses`. In friend mode the target locks an answer first (0 points), then other members guess. The target cannot guess about themselves. An exact accepted answer scores 100. A second guess in the same round is rejected.
10. Advance rounds as the host with `POST /lobbies/{id}/advance`. After the last round the status is `done`.
11. Host can return everyone to the waiting room with `POST /lobbies/{id}/restart` when status is `done`. Anyone can `POST /lobbies/{id}/leave`.
12. Read `GET /lobbies/{id}/scores`. Each row is a member and the sum of that member's guess scores, sorted by username.

Existing databases that already ran `schema.sql` can add the new lobby columns with `sql/alter_lobby_settings.sql`.

## SQL injection defense

All client-influenced values go through **bound parameters** (`%s` + a value tuple) in `app/queries.py` and `app/friend_mode.py`. Values are never concatenated or interpolated into the SQL text. FastAPI/Pydantic also reject wrong shapes (non-int ids, bad dates, room codes that are not exactly 8 characters) before a query runs.

`tests/test_queries.py` sends lecture-style payloads (tautology, union, piggy-back, inference, comment) as usernames, passwords, room codes, and guess text and checks that tables still exist and the strings are stored as ordinary data. `tests/test_sql_parameterization.py` fails if app code starts building SQL with f-strings or string concatenation.

## Tests

With Postgres running and `TEST_DATABASE_URL` reachable:

```text
.venv\Scripts\python -m pytest
```

On macOS or Linux, use `.venv/bin/python -m pytest`. The tests drop and recreate the test database named in `TEST_DATABASE_URL`.
