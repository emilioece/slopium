import os
from datetime import datetime, timedelta, timezone

import jwt

ALGORITHM = "HS256"
_DEV_SECRET = "dev-secret"


def create_token(user_id: int) -> str:
    payload = {
        "sub": str(user_id),
        "exp": datetime.now(timezone.utc) + timedelta(hours=12),
    }
    return jwt.encode(payload, _secret(), algorithm=ALGORITHM)


def read_token(token: str) -> int:
    payload = jwt.decode(token, _secret(), algorithms=[ALGORITHM])
    return int(payload["sub"])


def _secret() -> str:
    secret = os.environ.get("JWT_SECRET", _DEV_SECRET)
    if os.environ.get("APP_ENV") == "production" and (
        not secret or secret == _DEV_SECRET
    ):
        raise RuntimeError(
            "APP_ENV=production requires a non-default JWT_SECRET"
        )
    return secret
