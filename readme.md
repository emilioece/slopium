# database final

A FastAPI service for a room-code guessing game. Questions and the hidden answers come from `demo/professor_qa.json`. Players register, join a lobby, and submit one guess per round. The score is how close that guess is to an accepted answer.

The service uses psycopg to talk to PostgreSQL. Table definitions are in `sql/schema.sql`. The game's SQL is in `app/queries.py`.

## Database design

The schema is in third normal form. A fact is stored in one place, and a row in one table points at a row in another with a key. `sql/schema.sql` is the definition. The demo in `demo/professor_qa.json` is loaded as those rows, not as one blob.

```mermaid
erDiagram
    Users ||--o{ Lobby : hosts
    Users ||--o{ LobbyUsers : joins
    Lobby ||--o{ LobbyUsers : has
    Topics ||--o{ Questions : groups
    Questions ||--o{ Answers : "accepted phrasings"
    Users ||--o{ Answers : writes
    Lobby ||--o{ LobbyQuestions : schedules
    Questions ||--o{ LobbyQuestions : "asked as"
    Users ||--o{ LobbyQuestions : "target answers"
    LobbyQuestions ||--o{ Guesses : "round of"
    Users ||--o{ Guesses : submits
    Lobby |o--o| LobbyQuestions : "current round"
```

### Normal form

First normal form: every column holds one value. Accepted phrasings are not a list inside `Questions`. `atomicity` and `atomic` are two rows in `Answers`. Players are not an array on `Lobby`. Each player is a row in `LobbyUsers`.

Second normal form: a column that describes a composite key depends on the whole key.

- `LobbyUsers.joined_at` depends on `(lobby_id, user_id)`. It does not depend on the lobby alone or the user alone.
- `LobbyQuestions.question_id` and `target_user_id` depend on `(lobby_id, round_number)`. Round 1 is a different question in a different lobby.
- `Guesses` does not store `question_id`. The pair `(lobby_id, round_number)` already picks the question through `LobbyQuestions`. Copying `question_id` onto the guess would depend on only part of the guess key `(lobby_id, round_number, user_id)`.

Third normal form: a column does not depend on another non-key column.

- `Questions` stores `topic_id`. The name `Transactions` is one row in `Topics`. Renaming the topic changes that row, not every question.
- `Answers` stores `author_user_id`. The username stays on `Users`.
- `Lobby` stores `host_user_id`. The host's name stays on `Users`.
- `LobbyQuestions` stores `question_id`. The question text stays on `Questions`.

`Guesses.score` is the result written down for that submission. It is not copied from another table. The same guess text can score 100 on one question and less on another, because the accepted phrasings are rows in `Answers`.

### Keys

| Table | Primary key | Other keys | Points at |
| --- | --- | --- | --- |
| `Users` | `user_id` | `username` | |
| `Lobby` | `lobby_id` | `room_code` | `host_user_id` → `Users`. `(lobby_id, current_round)` → `LobbyQuestions` |
| `LobbyUsers` | `(lobby_id, user_id)` | | both columns, and deleting a lobby or user deletes the membership |
| `Topics` | `topic_id` | `topic_name` | |
| `Questions` | `question_id` | | `topic_id` → `Topics` |
| `Answers` | `answer_id` | `(question_id, author_user_id, answer_text)` | `Questions` and `Users`. Deleting a question deletes its phrasings |
| `LobbyQuestions` | `(lobby_id, round_number)` | `(lobby_id, question_id)` | `Lobby`, `Questions`, and `target_user_id` → `Users` |
| `Guesses` | `guess_id` | `(lobby_id, round_number, user_id)` | `(lobby_id, round_number)` → `LobbyQuestions`, and `user_id` → `Users` |

`current_round` is null while a lobby is `waiting`, so the foreign key is not checked yet. After the host starts, it has to be a round that was inserted into `LobbyQuestions`. `status` can only be `waiting`, `playing`, or `done`. `score` is null until it is set, and then it has to be from 0 to 100. One user can submit one guess per round. One question can be scheduled once per lobby.

Identity columns (`GENERATED ALWAYS AS IDENTITY`) are the surrogate primary keys. The `UNIQUE` constraints are the natural keys.

### Rows the demo loads

On an empty database, `load_demo` inserts these rows. The identity numbers follow that insert order.

`Users`

| user_id | username |
| --- | --- |
| 1 | professor |

The password column holds a hash, not `demo-password`.

`Topics`

| topic_id | topic_name |
| --- | --- |
| 1 | Transactions |
| 2 | Design |

`Questions`

| question_id | topic_id | question |
| --- | --- | --- |
| 1 | 1 | Which transaction property means a change is all or nothing? |
| 2 | 1 | What isolation anomaly reads data from a transaction that later rolls back? |
| 3 | 2 | What normal form removes transitive dependencies on the key? |
| 4 | 2 | What attack inserts hostile SQL through unchecked input? |

`Answers` — `author_user_id` is 1, the professor row. Two phrasings of one question are two rows.

| answer_id | question_id | answer_text |
| --- | --- | --- |
| 1 | 1 | atomicity |
| 2 | 1 | atomic |
| 3 | 2 | dirty read |
| 4 | 3 | third normal form |
| 5 | 3 | 3NF |
| 6 | 4 | SQL injection |

Starting a lobby does not copy those questions. It inserts one `LobbyQuestions` row per question: `(lobby_id, round_number, question_id, target_user_id)`. `target_user_id` is the professor, so scoring reads that user's `Answers` rows. Players who register later are new `Users` rows and `LobbyUsers` rows. Their guesses are `Guesses` rows.

### How the SQL crosses tables

The question list for a new lobby joins questions to the author's answers. A question with no answer from that user is not a round.

```sql
SELECT DISTINCT q.question_id
FROM Questions q
JOIN Answers a ON a.question_id = q.question_id
WHERE a.author_user_id = %s
ORDER BY q.question_id
```

The current round starts at `Lobby.current_round`, finds that round in `LobbyQuestions`, and reads the text from `Questions`. It does not join `Answers`, so the response cannot leak an accepted phrasing.

```sql
SELECT lq.round_number, lq.question_id, q.question, lq.target_user_id
FROM Lobby l
JOIN LobbyQuestions lq
  ON lq.lobby_id = l.lobby_id
 AND lq.round_number = l.current_round
JOIN Questions q ON q.question_id = lq.question_id
WHERE l.lobby_id = %s
```

Scoring then reads `Answers` for that `question_id` and `target_user_id`. The insert into `Guesses` names the lobby, the user, and the round. The foreign key rejects a round that `LobbyQuestions` does not have. The unique key rejects a second guess by the same user in that round.

The scoreboard keeps every member, including a member who has not guessed. That is the left join from `LobbyUsers` to `Guesses`. The name comes from `Users`. The total is `SUM` of the stored scores.

```sql
SELECT u.user_id, u.username, COALESCE(SUM(g.score), 0) AS score
FROM LobbyUsers lu
JOIN Users u ON u.user_id = lu.user_id
LEFT JOIN Guesses g
  ON g.lobby_id = lu.lobby_id
 AND g.user_id = lu.user_id
WHERE lu.lobby_id = %s
GROUP BY u.user_id, u.username
ORDER BY u.username
```

Deleting a lobby deletes its `LobbyUsers`, `LobbyQuestions`, and `Guesses` rows (`ON DELETE CASCADE`). Deleting a question deletes its `Answers` rows. A question that is already scheduled cannot be deleted, because `LobbyQuestions.question_id` has no cascade.

## SQL injection

Every value that comes from a client is a bound `%s` parameter in `app/queries.py`. psycopg sends the value separately from the statement, so the database parses the SQL before it sees that value. Usernames, passwords, room codes, and guesses never get concatenated into the query text. A password is hashed in Python and is not part of a SQL statement at all. `date_of_birth` has to be a date, and a lobby id in the path has to be an integer, so those shapes are rejected before a query runs.

The tests in `tests/test_queries.py` send the four usual attack classes through register, login, join, and guess:

| Attack | What it tries to do | What happens here |
| --- | --- | --- |
| Tautology | Make a `WHERE` clause true for every row | Login fails. A room code of that shape does not match a real lobby. |
| Union | Append another `SELECT` and read other rows | The string is stored as one username or one guess. The lookup returns that one row. |
| Piggy-backed | Run a second statement, such as `DROP TABLE` | `Users` is still there afterward, and the guess text is the whole string. |
| Inference | Ask a true-or-false question by how the query behaves | The string does not change who can log in. The wrong password still fails. |

A stored username or guess is also bound again when it is read. Saving the string and using it later does not turn it into a statement.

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
3. Create a lobby as the host with `POST /lobbies`. The response includes an 8-character room code. The host is a member.
4. Join as the other user with `POST /lobbies/join` and `{"room_code": "<code>"}`. The lobby has to still be `waiting`. Joining again returns the same lobby.
5. Read `GET /lobbies/{id}/members` as a member. Each row is a username, whether they are the host, and when they joined. Scores are not included.
6. Start the lobby as the host with `POST /lobbies/{id}/start`. This builds one round per question that already has an answer. `scripts.load_demo` is one way to load that set.
7. Read `GET /lobbies/{id}/round`. The response is the question only: round number, question id, and question text.
8. Submit a guess with `POST /lobbies/{id}/guesses`. Only members can guess. An exact accepted answer scores 100. A different guess scores less. A second guess in the same round is rejected.
9. Advance rounds as the host with `POST /lobbies/{id}/advance`. After the last round the status is `done`.
10. Read `GET /lobbies/{id}/scores`. Each row is a member and the sum of that member's guess scores, sorted by username.

## Tests

With Postgres running and `TEST_DATABASE_URL` reachable:

```text
.venv\Scripts\python -m pytest
```

On macOS or Linux, use `.venv/bin/python -m pytest`. The tests drop and recreate the test database named in `TEST_DATABASE_URL`.

## Scoring

`score_guess` in `app/scoring.py` returns 100 when the guess matches an accepted `Answers` row after lowercasing and collapsing whitespace. Any other guess gets a lower score from character similarity. That number is stored on the `Guesses` row for the round. Replacing `score_guess` with an embedding comparison keeps the same score column.
