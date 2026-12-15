# Slopium API

Base URL (local): `http://127.0.0.1:8000`  
Live API: `https://api.slopium.jesspipeline.com`  
Auth: `Authorization: Bearer <jwt>` after login (12-hour expiry). Missing token → 403; invalid → 401.

Endpoint ownership is split **half and half by partner**, not by who owns the underlying tables (table DDL ownership is listed in `docs/design.md` / README and is a separate split).

---

## Shared / ops

### `GET /`

| | |
|---|---|
| **Owner** | — |
| **Purpose** | Redirect to interactive OpenAPI docs |
| **Business logic** | Redirect → `/docs` |
| **Request** | none |
| **Response** | 302 to `/docs` |

### `GET /health`

| | |
|---|---|
| **Owner** | — |
| **Purpose** | Liveness / which scorer backend is loaded |
| **Business logic** | Report status and active scorer name |
| **Request** | none |
| **Response** | `{ "status": "ok", "scorer": "thenlper/gte-base" }` |

---

## Emilio Lopez

### `POST /users`

| | |
|---|---|
| **Purpose** | Register a new account |
| **Business logic** | Validate username 1–50 chars; password 8–72 chars and ≤72 bytes; hash password with bcrypt; insert `Users`; reject duplicate username |
| **Request** | `{ "username": "ada", "password": "correct-password", "date_of_birth": "2001-02-03" }` (`date_of_birth` optional) |
| **Response** | `201` `{ "user_id": 1, "username": "ada" }` · `409` username taken |

### `POST /login`

| | |
|---|---|
| **Purpose** | Authenticate and receive a JWT |
| **Business logic** | Look up user; verify bcrypt hash; issue HS256 bearer token (12h) |
| **Request** | `{ "username": "ada", "password": "correct-password" }` |
| **Response** | `{ "access_token": "<jwt>", "token_type": "bearer" }` · `401` invalid credentials |

### `POST /lobbies/{lobby_id}/start`

| | |
|---|---|
| **Purpose** | Host starts the game and schedules rounds |
| **Business logic** | Must be host; lobby `waiting`. `mode=friend` schedules `{player}` friend questions for members; `mode=professor` samples seeded Q&A if present (not used in graded demo). Sets status `playing`, `current_round=1` |
| **Request** | `{ "mode": "friend" }` (default in older clients may be professor) |
| **Response** | `{ "lobby_id": 1, "status": "playing", "current_round": 1, "mode": "friend" }` · `403` not host · `409` already started / no questions |

### `GET /lobbies/{lobby_id}/round`

| | |
|---|---|
| **Purpose** | Current round question and reveal state |
| **Business logic** | Member only; lobby must be `playing`. Fill `{player}` with target username. While awaiting target answer, board stays closed. After target locks, guessers have 30s or until all guess; then reveal answer + scores. Subject bonus refreshed from guesser average when revealed |
| **Request** | path `lobby_id`; Bearer |
| **Response** | Round view: `round_number`, `question`, `target_username`, `you_are_target`, `awaiting_target`, timers, `revealed`, `correct_answer`, `round_guesses[]`, etc. · `409` not playing |

### `POST /lobbies/{lobby_id}/guesses`

| | |
|---|---|
| **Purpose** | Submit the one allowed guess (or target answer) this round |
| **Business logic** | Member; playing; one row per `(lobby, round, user)`. If no answers yet, only the **target** may submit — inserts `Answers` and a guess with score 0 (subject bonus filled later). Guessers are scored with the embedding scorer against the target’s answers (0–100). Target cannot guess after locking |
| **Request** | `{ "guess_text": "pepperoni pizza" }` |
| **Response** | `201` `{ "guess_id": 1, "score": 100, "role": "guesser", "subject_score": 80 }` · `409` already guessed / waiting for target |

### `POST /lobbies/{lobby_id}/advance`

| | |
|---|---|
| **Purpose** | Host moves to the next round or finishes the lobby |
| **Business logic** | Host only; playing. If a later `LobbyQuestions` row exists, bump `current_round`; else set status `done` |
| **Request** | path only; Bearer |
| **Response** | `{ "status": "playing", "current_round": 2 }` or `{ "status": "done", "current_round": N }` |

### `GET /lobbies/{lobby_id}/scores`

| | |
|---|---|
| **Purpose** | Scoreboard for the lobby |
| **Business logic** | Member only. Aggregate `SUM(score)` per member from `Guesses`, sorted by username |
| **Request** | path; Bearer |
| **Response** | `[{ "user_id": 1, "username": "alice", "score": 160 }]` |

---

## Ivan Esparza

### `POST /lobbies`

| | |
|---|---|
| **Purpose** | Create a waiting lobby; caller becomes host and member |
| **Business logic** | Allocate unique 8-char room code; insert Lobby + LobbyUsers; defaults `round_seconds=10`, `max_rounds=5` |
| **Request** | empty body; Bearer |
| **Response** | `201` LobbySummary `{ lobby_id, room_code, status, current_round, round_seconds, max_rounds, host_user_id }` |

### `POST /lobbies/join`

| | |
|---|---|
| **Purpose** | Join a lobby by room code |
| **Business logic** | Code must exist; new joiners only while `waiting`; re-join is idempotent |
| **Request** | `{ "room_code": "ABCD2345" }` (exactly 8 chars) |
| **Response** | LobbySummary · `404` not found · `409` not open |

### `GET /lobbies/{lobby_id}`

| | |
|---|---|
| **Purpose** | Lobby summary for polling |
| **Business logic** | Member only |
| **Request** | path; Bearer |
| **Response** | LobbySummary |

### `POST /lobbies/{lobby_id}/leave`

| | |
|---|---|
| **Purpose** | Leave the lobby |
| **Business logic** | Member only. If host leaves, reassign host to next member. If no members remain, delete lobby (cascade rounds/guesses) |
| **Request** | path; Bearer |
| **Response** | `{ "left": true, "lobby_deleted": false, "new_host_user_id": 3 }` |

### `PATCH /lobbies/{lobby_id}/settings`

| | |
|---|---|
| **Purpose** | Host updates settings while waiting |
| **Business logic** | Host; status `waiting`. `round_seconds` ∈ {5,10,15}; `max_rounds` 1–20 |
| **Request** | `{ "round_seconds": 10, "max_rounds": 8 }` |
| **Response** | LobbySummary · `409` not waiting |

### `POST /lobbies/{lobby_id}/restart`

| | |
|---|---|
| **Purpose** | Host returns a finished lobby to waiting |
| **Business logic** | Host; status `done`. Clears rounds/guesses; status → `waiting` |
| **Request** | path; Bearer |
| **Response** | LobbySummary · `409` not finished |

### `GET /lobbies/{lobby_id}/members`

| | |
|---|---|
| **Purpose** | List members and host flag |
| **Business logic** | Member only; join order; scores are a separate route |
| **Request** | path; Bearer |
| **Response** | `[{ "user_id", "username", "is_host", "joined_at" }]` |
