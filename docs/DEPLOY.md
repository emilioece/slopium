# AWS demo deployment

Deploy Slopium for a live demo: **Vercel** serves the Next.js UI, one **EC2** box runs Postgres + FastAPI + Caddy (HTTPS).

```text
  browsers
     |
     v
  Vercel  web/  ----HTTPS---->  https://slopium.<domain>
     |
     | NEXT_PUBLIC_API_URL
     v
  EC2 + Caddy  --------------->  https://api.slopium.<domain>
     |
     +--> api (uvicorn :8000)
     +--> postgres (private)
```

Local `docker-compose.yml` is unchanged (dev on port 5433). Production uses `deploy/docker-compose.prod.yml` only.

On redeploy, `deploy/init_db.sh` skips a full schema recreate when tables exist, then runs `sql/alter_lobby_settings.sql` so new Lobby columns (`round_seconds`, `max_rounds`) land on the live Postgres volume without wiping data.

## Required environment

On the EC2 host, `deploy/.env` (created by `deploy/bootstrap.sh`):

| Variable | Purpose |
| --- | --- |
| `API_DOMAIN` | Public hostname for Caddy (e.g. `api.slopium.example.com`) |
| `CORS_ORIGINS` | Comma-separated web origins (e.g. `https://slopium.example.com`) |
| `POSTGRES_PASSWORD` | Postgres password (generated once; do not rotate casually) |
| `JWT_SECRET` | JWT signing key (must not be `dev-secret` when `APP_ENV=production`) |

Optional bootstrap env:

| Variable | Purpose |
| --- | --- |
| `REPO_URL` | Git remote (default `https://github.com/emilioece/slopium.git`) |
| `BRANCH` | Branch to deploy (default `deploy/aws-demo`) |
| `MODEL_URL` | HTTPS URL to download `model.safetensors` onto the instance |

API process also sets `APP_ENV=production` and `SCORER_WARMUP=1` in compose.

## DNS (GoDaddy or any registrar)

1. Create an **A** record: `api.slopium` → Elastic IP of the EC2 instance.
2. After connecting the Vercel project, add the **CNAME** Vercel shows for `slopium` (or apex + www per their docs).

Wait for DNS before expecting Caddy certificates to succeed.

## EC2

Suggested: Ubuntu 24.04, **t3.medium** (4 GB), Elastic IP, security group:

- **80 / 443** from `0.0.0.0/0` (and `::/0` if you use IPv6)
- **22** only from your IP, or use EC2 Instance Connect / SSM and leave 22 closed

Then as root:

```bash
export API_DOMAIN=api.slopium.example.com
export CORS_ORIGINS=https://slopium.example.com
# optional: export MODEL_URL=https://.../model.safetensors
# optional: export BRANCH=deploy/aws-demo
curl -fsSL https://raw.githubusercontent.com/emilioece/slopium/deploy/aws-demo/deploy/bootstrap.sh -o /tmp/bootstrap.sh
# or clone first, then:
bash /opt/slopium/deploy/bootstrap.sh   # after clone
# or from a fresh box after copying the script:
bash /tmp/bootstrap.sh
```

Prefer cloning once, then:

```bash
git clone -b deploy/aws-demo https://github.com/emilioece/slopium.git /opt/slopium
export API_DOMAIN=...
export CORS_ORIGINS=...
bash /opt/slopium/deploy/bootstrap.sh
```

## Vercel (`web/`)

1. Import `emilioece/slopium`.
2. **Root Directory:** `web`
3. Env: `NEXT_PUBLIC_API_URL=https://api.slopium.example.com`
4. Deploy.

`NEXT_PUBLIC_*` is baked in at **build** time — change it, then redeploy.

Do not change `web/` source for this deploy path; only configure Vercel.

## Verify scorer

```bash
curl -fsS https://api.slopium.example.com/health
```

Expect JSON like `{"status":"ok","scorer":"thenlper/gte-base"}` (Hub bake) or `"finetuned"` when `model.safetensors` is present on the instance / image.

## Smoke test

1. Open `https://slopium.example.com`.
2. Register two users in two browsers.
3. Host a lobby, guest joins with the room code.
4. Host starts **friend** mode.
5. Target locks an answer; other player guesses; scores update.
6. Host advances to the next round.

## Redeploy

```bash
cd /opt/slopium
git pull --ff-only origin deploy/aws-demo   # or main after merge
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
```

Secrets in `deploy/.env` are preserved across re-runs of `bootstrap.sh`.

## Tear-down checklist

1. Terminate the EC2 instance.
2. Release the Elastic IP.
3. Delete leftover EBS volumes / snapshots.
4. Delete any S3 bucket used for `MODEL_URL` weights.
5. Delete the security group if unused.
6. Remove DNS A/CNAME records.
7. Remove or disconnect the Vercel project / custom domain.
8. Check AWS Billing the next day for stragglers.
