# Deploying the live demo

How we run Slopium for demos: **Vercel** hosts the Next.js site, one **EC2** box runs Postgres, FastAPI, and Caddy for HTTPS.

```text
browsers → Vercel (web/)     https://slopium.<domain>
              |
              | NEXT_PUBLIC_API_URL
              v
         EC2 + Caddy         https://api.slopium.<domain>
              |
              +-- api (uvicorn :8000)
              +-- postgres (private on the box)
```

Local `docker-compose.yml` is still for dev (Postgres on 5433). Prod uses `deploy/docker-compose.prod.yml`.

When you redeploy, `deploy/init_db.sh` won’t wipe an existing schema. It only applies `sql/alter_lobby_settings.sql` if those Lobby columns (`round_seconds`, `max_rounds`) are missing.

Our live setup is roughly `slopium.jesspipeline.com` / `api.slopium.jesspipeline.com`.

## Env on the EC2 box

`deploy/bootstrap.sh` writes `deploy/.env`. You need at least:

| Variable | What it’s for |
| --- | --- |
| `API_DOMAIN` | Hostname Caddy serves, e.g. `api.slopium.jesspipeline.com` |
| `CORS_ORIGINS` | Web origin(s), e.g. `https://slopium.jesspipeline.com` |
| `POSTGRES_PASSWORD` | Postgres password (generated once — don’t casually rotate) |
| `JWT_SECRET` | JWT signing key (can’t be `dev-secret` when `APP_ENV=production`) |

Optional when bootstrapping:

| Variable | What it’s for |
| --- | --- |
| `REPO_URL` | Git remote (default `https://github.com/emilioece/slopium.git`) |
| `BRANCH` | Branch to pull (default `deploy/aws-demo`) |
| `MODEL_URL` | HTTPS URL so the box can download `model.safetensors` |

Compose also sets `APP_ENV=production` and `SCORER_WARMUP=1` on the API.

## DNS

1. **A** record: `api.slopium` → EC2 Elastic IP  
2. Whatever **CNAME** (or apex) Vercel gives you for `slopium`

Give DNS a bit to settle before you expect Caddy certs to work.

## EC2

Ubuntu 24.04, **t3.medium** (4 GB) is enough. Attach an Elastic IP. Security group:

- **80 / 443** open to the world  
- **22** only from your IP (or skip 22 and use Instance Connect / SSM)

Clone and bootstrap:

```bash
git clone -b deploy/aws-demo https://github.com/emilioece/slopium.git /opt/slopium
export API_DOMAIN=api.slopium.jesspipeline.com
export CORS_ORIGINS=https://slopium.jesspipeline.com
# optional: export MODEL_URL=https://.../model.safetensors
bash /opt/slopium/deploy/bootstrap.sh
```

Or pull just the script on a fresh box:

```bash
export API_DOMAIN=...
export CORS_ORIGINS=...
curl -fsSL https://raw.githubusercontent.com/emilioece/slopium/deploy/aws-demo/deploy/bootstrap.sh -o /tmp/bootstrap.sh
bash /tmp/bootstrap.sh
```

## Vercel (`web/`)

1. Import `emilioece/slopium`
2. Root directory: `web`
3. Env: `NEXT_PUBLIC_API_URL=https://api.slopium.jesspipeline.com`
4. Deploy

`NEXT_PUBLIC_*` is fixed at **build** time, so change the URL → redeploy. You shouldn’t need to edit `web/` source for this path — just Vercel config.

## Check the API / scorer

```bash
curl -fsS https://api.slopium.jesspipeline.com/health
```

Something like `{"status":"ok","scorer":"thenlper/gte-base"}` means Hub bake; `"finetuned"` if `model.safetensors` is on the instance.

## Quick smoke test

1. Open the Vercel site  
2. Register two users (two browsers / profiles)  
3. Host creates a lobby; other player joins with the room code  
4. Start **friend** mode  
5. Target answers, other person guesses, scores move  
6. Host advances

## Redeploy

```bash
cd /opt/slopium
git pull --ff-only origin deploy/aws-demo   # or main if that’s what you deploy
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
```

`deploy/.env` stays put across bootstrap re-runs, so you don’t have to re-type secrets every time.
