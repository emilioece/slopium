from datetime import date

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from psycopg import Connection
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.deps import get_conn
from app.lobbies import router as lobby_router
from app.passwords import hash_password, verify_password
from app.queries import find_user_by_username, insert_user
from app.tokens import create_token

app = FastAPI(
    title="database final",
    description=(
        "Room-code guessing game. Register, join a lobby, and submit one guess "
        "per round. Questions and accepted answers are the rows loaded into "
        "Questions and Answers."
    ),
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(lobby_router)


class RegisterRequest(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(
        min_length=8,
        max_length=72,
        description="8 to 72 characters, and at most 72 bytes.",
    )
    date_of_birth: date | None = Field(
        default=None,
        description="Stored on the user. Not used in scoring.",
    )
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "username": "ada",
                    "password": "correct-password",
                    "date_of_birth": "2001-02-03",
                }
            ]
        }
    )

    @field_validator("password")
    @classmethod
    def password_fits_bcrypt(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("password must be at most 72 bytes")
        return value


class LoginRequest(BaseModel):
    username: str
    password: str
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [{"username": "ada", "password": "correct-password"}]
        }
    )


class UserCreated(BaseModel):
    user_id: int
    username: str
    model_config = ConfigDict(
        json_schema_extra={"examples": [{"user_id": 1, "username": "ada"}]}
    )


class TokenResponse(BaseModel):
    access_token: str
    token_type: str
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [{"access_token": "<jwt>", "token_type": "bearer"}]
        }
    )


@app.get("/", include_in_schema=False)
def root():
    return RedirectResponse("/docs")


@app.post(
    "/users",
    status_code=201,
    response_model=UserCreated,
    responses={409: {"description": "username already registered"}},
)
def register(body: RegisterRequest, conn: Connection = Depends(get_conn)):
    """Create an account. The password is stored as a hash. date_of_birth is optional and unused in scoring."""
    try:
        user_id = insert_user(
            conn, body.username, hash_password(body.password), body.date_of_birth
        )
    except UniqueViolation:
        raise HTTPException(status_code=409, detail="username already registered") from None
    return {"user_id": user_id, "username": body.username}


@app.post(
    "/login",
    response_model=TokenResponse,
    responses={401: {"description": "invalid username or password"}},
)
def login(body: LoginRequest, conn: Connection = Depends(get_conn)):
    """Return a bearer token that expires after 12 hours."""
    user = find_user_by_username(conn, body.username)
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="invalid username or password")
    return {"access_token": create_token(user.user_id), "token_type": "bearer"}
