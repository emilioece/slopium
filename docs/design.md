# Slopium — ERD reduction / design notes

Emilio Lopez & Ivan Esparza  
CS 443

We built the ERD in Lucid together (see `ERD.png`). Below is how that diagram turns into tables. Relationships use **N** for the many side the same way we did in lecture.

We also split table ownership 4 and 4 (DDL / constraints / seed for that half). Endpoint ownership is a different split on purpose — not “you own the table so you own every route that touches it.” Details are in the README and `API.md`.

- Emilio: Users, Topics, Questions, Answers  
- Ivan: Lobby, LobbyUsers, LobbyQuestions, Guesses  

---

## Tables (from the ERD)

**Users**  
PK: `user_id`  
No FKs.  
`username` is unique. We only store `password_hash`, never the raw password. `date_of_birth` is optional and we don’t use it for scoring.

**Lobby**  
PK: `lobby_id`  
FKs: `host_user_id` → Users; when a game is going, `(lobby_id, current_round)` → LobbyQuestions  
One row per room. `room_code` is unique (8 chars). `status` is waiting / playing / done. Host settings: `round_seconds` (5, 10, or 15) and `max_rounds` (1–20).  
Users → Lobby on host is **N:1**.

**LobbyUsers**  
PK: `(lobby_id, user_id)`  
FKs: both sides → Lobby and Users  
This is the bridge so Users and Lobby are **N:N**. `joined_at` is about that membership, not about the user alone or the lobby alone.

**Topics**  
PK: `topic_id`  
Just a name for grouping questions (`topic_name` unique). Keeps topic text out of Questions.

**Questions**  
PK: `question_id`  
FK: `topic_id` → Topics (**N:1**)  
The prompt text. Friend mode uses a `{player}` placeholder that we fill in at runtime.

**Answers**  
PK: `answer_id`  
FKs: `question_id` → Questions, `author_user_id` → Users (both **N:1**)  
One row per accepted wording (so we’re not stuffing a list into one column). Unique on `(question_id, author_user_id, answer_text)` so the same person can’t duplicate the same phrase for one question.

**LobbyQuestions**  
PK: `(lobby_id, round_number)`  
FKs: lobby, `question_id` → Questions, `target_user_id` → Users  
This is “which question is round N in this lobby, and who’s the subject.” Also unique on `(lobby_id, question_id)` so we don’t schedule the same question twice in one game.  
Lobby → LobbyQuestions is **N:1** from the questions side (many rounds per lobby).

**Guesses**  
PK: `guess_id`  
FKs: `user_id` → Users; `(lobby_id, round_number)` → LobbyQuestions  
One guess per person per round (unique on that triple). `score` is 0–100 when we have one.  
We deliberately do **not** store `question_id` here — the round already points at the question through LobbyQuestions.

---

## Normal forms

We’re in **3NF**.

For **1NF**, answers are separate rows instead of a comma-separated list or array of phrasings.

For **2NF**, the main thing we were careful about is Guesses. If we had put `question_id` on Guesses while the key for the round is `(lobby_id, round_number)`, that question would depend on only part of what’s going on with the round. Pulling the question only from LobbyQuestions avoids that partial dependency.

For **3NF**, we don’t copy names around. Topic name stays on Topics (Questions only has `topic_id`). Host is `host_user_id`, not a duplicated username on Lobby. `joined_at` stays on LobbyUsers because it describes the membership pair.

We didn’t intentionally break normalization for performance or anything like that.

---

## How the API hits each table

Nothing here is a dummy table just to hit a count.

- Users — register / login  
- Lobby — create, join, get, settings, start, advance, restart, leave  
- LobbyUsers — join, leave, member list  
- Topics / Questions — scheduling rounds when a lobby starts (friend templates)  
- Answers — target locks their answer on guess submit; scoring reads them  
- LobbyQuestions — start, current round, advance  
- Guesses — submit guess, round reveal, scoreboard sum  

Seed data in `sql/seed.sql` is a small friend-mode example game. We didn’t use a professor Q&A bank for the demo we’re turning in.
