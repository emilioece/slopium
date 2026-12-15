# Slopium — presentation slides

Copy each `## Slide` section into PowerPoint / Google Slides, or present from this file.

---

## Slide 1 — Title

**Slopium**  
Room-code friend guessing game  
Emilio Lopez · Ivan Esparza  
CS 443 Database Systems  
Live: https://slopium.jesspipeline.com

---

## Slide 2 — What it is

- Multiplayer lobby with an 8-character room code
- Friend mode: one player is the “target”; others guess their answer
- Server scores guesses and keeps a running scoreboard
- Browser client talks **only** to the API — never to Postgres

---

## Slide 3 — Architecture

```text
Browser (Next.js)
    → HTTPS REST (FastAPI)
        → PostgreSQL (role: app)
```

- Parameterized SQL on the server
- JWT after login; host vs member checks on lobby routes

---

## Slide 4 — ERD (show Lucid export)

- 8 tables: Users, Lobby, LobbyUsers, Topics, Questions, Answers, LobbyQuestions, Guesses
- N:N Users↔Lobby via LobbyUsers
- Guesses link to rounds with composite FK `(lobby_id, round_number)` — no copied `question_id`
- Schema in **3NF** (see `docs/design.md`)

---

## Slide 5 — Partner split

ERD together. Tables and endpoints are **separate** half/half splits (endpoints not tied to table owners).

| | Emilio | Ivan |
|---|---|---|
| **Tables** | Users, Topics, Questions, Answers | Lobby, LobbyUsers, LobbyQuestions, Guesses |
| **Endpoints** | `/users`, `/login`, start, round, guesses, advance, scores | create/join/leave, settings, restart, members, get lobby |
| **Also** | Embedding scoring (CS 575) | Next.js frontend (joint UX tweaks) |

---

## Slide 6 — Live demo

1. Open https://slopium.jesspipeline.com  
2. Register two accounts / log in  
3. Host creates lobby → share room code  
4. Start **friend** mode → target answers → guesses → advance → scores  
5. Optional: show `/docs` on the API host

---

## Slide 7 — Security

- Bound parameters — no SQL injection via string glue
- bcrypt password hashes
- Dedicated limited DB role (`app`), not admin
- Secrets in `.env`, not in source

---

## Slide 8 — Scoring (brief)

- Exact/normalized match → 100
- Else sentence embeddings (`gte-base`) compare guess to answer key → 0–100
- Built with CS 575 techniques; fine-tune skipped so surface variants stay rule-based

---

## Slide 9 — Q&A

Thanks — questions?
