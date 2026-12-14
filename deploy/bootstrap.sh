#!/bin/bash
set -euo pipefail

# Idempotent root bootstrap for Ubuntu 24.04 demo hosts.
# Required env: API_DOMAIN, CORS_ORIGINS
# Optional: REPO_URL, BRANCH, MODEL_URL

if [[ "${EUID}" -ne 0 ]]; then
  echo "run as root" >&2
  exit 1
fi

: "${API_DOMAIN:?API_DOMAIN is required}"
: "${CORS_ORIGINS:?CORS_ORIGINS is required}"

REPO_URL="${REPO_URL:-https://github.com/emilioece/slopium.git}"
BRANCH="${BRANCH:-deploy/aws-demo}"
APP_DIR=/opt/slopium
ENV_FILE="${APP_DIR}/deploy/.env"

echo "==> ensuring 2G swap"
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> installing docker + git"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y docker.io docker-compose-v2 git curl ca-certificates openssl
systemctl enable --now docker

echo "==> syncing repo into ${APP_DIR}"
if [[ -d "${APP_DIR}/.git" ]]; then
  git -C "${APP_DIR}" fetch origin
  git -C "${APP_DIR}" checkout "${BRANCH}"
  git -C "${APP_DIR}" pull --ff-only origin "${BRANCH}"
else
  rm -rf "${APP_DIR}"
  git clone --branch "${BRANCH}" "${REPO_URL}" "${APP_DIR}"
fi

WEIGHTS="${APP_DIR}/slopium-scorer/slopium-scorer/model.safetensors"
if [[ -n "${MODEL_URL:-}" ]]; then
  echo "==> downloading model weights from MODEL_URL"
  mkdir -p "$(dirname "${WEIGHTS}")"
  curl -fL "${MODEL_URL}" -o "${WEIGHTS}"
  SIZE="$(wc -c < "${WEIGHTS}" | tr -d ' ')"
  HASH="$(sha256sum "${WEIGHTS}" | awk '{print $1}')"
  echo "model.safetensors size=${SIZE} sha256=${HASH}"
fi

echo "==> writing deploy/.env (preserving secrets on re-run)"
mkdir -p "$(dirname "${ENV_FILE}")"
if [[ ! -f "${ENV_FILE}" ]]; then
  umask 077
  cat > "${ENV_FILE}" <<EOF
POSTGRES_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
API_DOMAIN=${API_DOMAIN}
CORS_ORIGINS=${CORS_ORIGINS}
EOF
  chmod 600 "${ENV_FILE}"
else
  # Update public settings only; never rotate DB/JWT secrets in place.
  tmp="$(mktemp)"
  awk -v api="${API_DOMAIN}" -v cors="${CORS_ORIGINS}" '
    BEGIN { updated_api=0; updated_cors=0 }
    /^API_DOMAIN=/ { print "API_DOMAIN=" api; updated_api=1; next }
    /^CORS_ORIGINS=/ { print "CORS_ORIGINS=" cors; updated_cors=1; next }
    { print }
    END {
      if (!updated_api) print "API_DOMAIN=" api
      if (!updated_cors) print "CORS_ORIGINS=" cors
    }
  ' "${ENV_FILE}" > "${tmp}"
  chmod 600 "${tmp}"
  mv "${tmp}" "${ENV_FILE}"
fi

echo "==> building and starting compose stack"
cd "${APP_DIR}"
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build

echo "==> waiting for API health"
ok=0
for _ in $(seq 1 90); do
  if docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env \
    exec -T api curl -fsS http://127.0.0.1:8000/health >/tmp/slopium-health.json 2>/dev/null; then
    cat /tmp/slopium-health.json
    echo
    ok=1
    break
  fi
  sleep 2
done

if [[ "${ok}" -ne 1 ]]; then
  echo "health check failed; recent logs:" >&2
  docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env logs --tail=200 api caddy init postgres >&2 || true
  exit 1
fi

echo "==> bootstrap complete for ${API_DOMAIN}"
