# Frontend handoff — Slopium UI

Copy-paste agent prompt (no pstack required):

> You are styling the Slopium Next.js app in `web/`. Do **not** use pstack. Keep functionality intact: auth, lobby host/join/leave, friend vs professor start, auto-redirect to play, target-answers-first friend rounds, one guess per round, host-only advance, scoreboard polling, and the display-only round timer. Make the UI nicer but not crazy — one composition per page, stronger brand, better type/spacing/color, no dashboard clutter. Prefer editing `web/app/page.module.css`, `shell.tsx`, `page.tsx`, `lobby/page.tsx`, and `play/page.tsx`. Do not rewrite backend scoring or commit secrets / `model.safetensors`.

---

## Repo

- GitHub: https://github.com/emilioece/slopium  
- Work branch for this logic: `feature/friend-lobby` (merge to `main` when ready)  
- Local app: FastAPI `:8000`, Next `:3000`  
- Clone, then:

```bash
# API
cp .env.example .env
docker compose up -d
python -m venv .venv
# Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -m scripts.apply_schema
python -m scripts.load_demo
uvicorn app.main:app --reload --port 8000

# Web
cd web
cp .env.example .env.local
npm install
npm run dev
```

Optional timer length (seconds):

```env
# web/.env.local
NEXT_PUBLIC_ROUND_SECONDS=10
# for demos / testing
NEXT_PUBLIC_ROUND_SECONDS_TEST=5
```

Play prefers `NEXT_PUBLIC_ROUND_SECONDS`, then `NEXT_PUBLIC_ROUND_SECONDS_TEST`, else `10`.

---

## What the backend already does

| Feature | Behavior |
| --- | --- |
| Leave | `POST /lobbies/{id}/leave` — reassigns host or deletes empty lobby |
| Lobby summary | `GET /lobbies/{id}` — `status`, `host_user_id`, `current_round` |
| Friend start | `POST /lobbies/{id}/start` body `{ "mode": "friend" }` — needs ≥2 members |
| Professor start | `{ "mode": "professor" }` or omit — seeded Q&A |
| Round | `GET .../round` — filled `{player}` text, `you_are_target`, `awaiting_target`, `round_started_at` |
| Guesses | Target locks answer first (score 100). Others wait with `409 waiting for target to answer`, then BERT/similarity score |
| Advance | Host only — bumps round / marks `done`; refreshes `round_started_at` |
| Timer | **Display only** — countdown from `round_started_at`; at 0 show “waiting for host”; do **not** auto-advance |

`LobbyQuestions.target_user_id` already identifies the target player. No new target table.

---

## Files to style

| Path | Role |
| --- | --- |
| [`web/app/page.tsx`](web/app/page.tsx) | Login / register |
| [`web/app/lobby/page.tsx`](web/app/lobby/page.tsx) | Host/join/leave, mode select, members, start |
| [`web/app/play/page.tsx`](web/app/play/page.tsx) | Timer, target/guess UX, advance, scores |
| [`web/app/shell.tsx`](web/app/shell.tsx) | Chrome / nav / logout |
| [`web/app/page.module.css`](web/app/page.module.css) | Main styles |

---

## UX contracts to preserve

1. Lobby polls members + lobby summary; redirects to `/play` when status is `playing`.
2. Host sees **Start** + mode select; non-hosts see “waiting for leader”.
3. Play shows timer, question, target name, phase (`waiting for their answer` / `guessing open`).
4. Target button label: **Lock answer**; others: **Submit guess** (disabled while awaiting target).
5. Only host sees **Advance**.
6. One guess per user per round (API enforces).
7. Leave clears local lobby session.

---

## Acceptance checklist (2 live players)

1. Two browsers register/login.  
2. Host creates lobby; guest joins with room code; both see each other (+ leader mark).  
3. Host starts **friend** mode → both land on Play.  
4. Question reads like “What is Alice's favorite food?” (no raw `{player}`).  
5. Non-target cannot guess until target locks; target gets 100.  
6. Other player guesses; scoreboard updates (embeddings / similarity).  
7. Timer counts down; at 0 shows waiting-for-host; host Advance → round 2 with fresh timer.  
8. Leave works from lobby when waiting.

---

## Don’ts

- No pstack plugin.  
- Don’t redesign as a dense dashboard.  
- Don’t remove polling / friend two-phase behavior.  
- Don’t commit `.env`, weights, or secrets.  
- Don’t force-advance when the timer hits 0 unless product explicitly asks later.
