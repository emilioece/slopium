from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from psycopg import Connection
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, ConfigDict, Field

from app.deps import current_user_id, get_conn
from app.queries import (
    accepted_answers,
    add_member,
    current_round,
    find_lobby,
    find_lobby_by_code,
    find_user_by_username,
    has_guess,
    insert_guess,
    insert_lobby,
    insert_round,
    is_member,
    list_members,
    mark_lobby_done,
    mark_lobby_playing,
    max_round,
    question_ids_for_author,
    scoreboard,
    set_current_round,
)
from app.rooms import new_room_code
from app.scoring import score_guess

router = APIRouter()
PROFESSOR_USERNAME = "professor"


class JoinRequest(BaseModel):
    room_code: str = Field(min_length=8, max_length=8)
    model_config = ConfigDict(
        json_schema_extra={"examples": [{"room_code": "ABCD2345"}]}
    )


class GuessRequest(BaseModel):
    guess_text: str = Field(min_length=1, max_length=255)
    model_config = ConfigDict(
        json_schema_extra={"examples": [{"guess_text": "atomicity"}]}
    )


class LobbySummary(BaseModel):
    lobby_id: int
    room_code: str
    status: str


class StartedLobby(BaseModel):
    lobby_id: int
    status: str
    current_round: int


class RoundView(BaseModel):
    round_number: int
    question_id: int
    question: str


class GuessResult(BaseModel):
    guess_id: int
    score: float


class AdvanceResult(BaseModel):
    status: str
    current_round: int


class ScoreRow(BaseModel):
    user_id: int
    username: str
    score: float


class MemberRow(BaseModel):
    user_id: int
    username: str
    is_host: bool
    joined_at: datetime


_TOKEN_ERRORS = {
    401: {"description": "invalid token"},
    403: {"description": "Not authenticated"},
}


def _lobby_or_404(conn: Connection, lobby_id: int):
    lobby = find_lobby(conn, lobby_id)
    if lobby is None:
        raise HTTPException(status_code=404, detail="lobby not found")
    return lobby


def _require_member(conn: Connection, lobby_id: int, user_id: int) -> None:
    if not is_member(conn, lobby_id, user_id):
        raise HTTPException(status_code=403, detail="not a member of this lobby")


@router.post(
    "/lobbies",
    status_code=201,
    response_model=LobbySummary,
    responses={
        **_TOKEN_ERRORS,
        500: {"description": "could not allocate a room code"},
    },
)
def create_lobby(
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Create a waiting lobby. The host is a member. The room code is 8 characters."""
    for _ in range(5):
        room_code = new_room_code()
        try:
            # Savepoint: a taken room code must not abort the request transaction.
            with conn.transaction():
                lobby_id = insert_lobby(conn, room_code, user_id)
        except UniqueViolation:
            continue
        add_member(conn, lobby_id, user_id)
        return {"lobby_id": lobby_id, "room_code": room_code, "status": "waiting"}
    raise HTTPException(status_code=500, detail="could not allocate a room code")


@router.post(
    "/lobbies/join",
    response_model=LobbySummary,
    responses={
        **_TOKEN_ERRORS,
        404: {"description": "lobby not found"},
        409: {"description": "lobby is not open"},
    },
)
def join_lobby(
    body: JoinRequest,
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Join a waiting lobby by room code. Joining again returns the lobby."""
    lobby = find_lobby_by_code(conn, body.room_code)
    if lobby is None:
        raise HTTPException(status_code=404, detail="lobby not found")
    if not is_member(conn, lobby.lobby_id, user_id):
        if lobby.status != "waiting":
            raise HTTPException(status_code=409, detail="lobby is not open")
        add_member(conn, lobby.lobby_id, user_id)
    return {
        "lobby_id": lobby.lobby_id,
        "room_code": lobby.room_code,
        "status": lobby.status,
    }


@router.post(
    "/lobbies/{lobby_id}/start",
    response_model=StartedLobby,
    responses={
        401: {"description": "invalid token"},
        403: {"description": "Not authenticated, or only the host can start"},
        404: {"description": "lobby not found"},
        409: {
            "description": "lobby has already started, or the professor demo is not loaded"
        },
    },
)
def start_lobby(
    lobby_id: int,
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Host starts the game and builds one round per professor question."""
    lobby = _lobby_or_404(conn, lobby_id)
    if lobby.host_user_id != user_id:
        raise HTTPException(status_code=403, detail="only the host can start")
    if lobby.status != "waiting":
        raise HTTPException(status_code=409, detail="lobby has already started")
    professor = find_user_by_username(conn, PROFESSOR_USERNAME)
    if professor is None:
        raise HTTPException(status_code=409, detail="professor demo is not loaded")
    question_ids = question_ids_for_author(conn, professor.user_id)
    if not question_ids:
        raise HTTPException(status_code=409, detail="professor demo is not loaded")
    for round_number, question_id in enumerate(question_ids, start=1):
        insert_round(
            conn, lobby_id, question_id, round_number, professor.user_id
        )
    mark_lobby_playing(conn, lobby_id)
    return {"lobby_id": lobby_id, "status": "playing", "current_round": 1}


@router.get(
    "/lobbies/{lobby_id}/round",
    response_model=RoundView,
    responses={
        401: {"description": "invalid token"},
        403: {"description": "Not authenticated, or not a member of this lobby"},
        404: {"description": "lobby not found"},
        409: {"description": "lobby is not playing, or the current round is missing"},
    },
)
def get_round(
    lobby_id: int,
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Current question for members. Accepted answers are not included."""
    lobby = _lobby_or_404(conn, lobby_id)
    _require_member(conn, lobby_id, user_id)
    if lobby.status != "playing":
        raise HTTPException(status_code=409, detail="lobby is not playing")
    row = current_round(conn, lobby_id)
    if row is None:
        raise HTTPException(status_code=409, detail="current round is missing")
    return {
        "round_number": row.round_number,
        "question_id": row.question_id,
        "question": row.question,
    }


@router.post(
    "/lobbies/{lobby_id}/guesses",
    status_code=201,
    response_model=GuessResult,
    responses={
        401: {"description": "invalid token"},
        403: {"description": "Not authenticated, or not a member of this lobby"},
        404: {"description": "lobby not found"},
        409: {"description": "lobby is not playing, or already guessed this round"},
    },
)
def guess(
    lobby_id: int,
    body: GuessRequest,
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Submit one guess for the current round. Members only. An exact answer scores 100."""
    lobby = _lobby_or_404(conn, lobby_id)
    _require_member(conn, lobby_id, user_id)
    if lobby.status != "playing":
        raise HTTPException(status_code=409, detail="lobby is not playing")
    if has_guess(conn, lobby_id, lobby.current_round, user_id):
        raise HTTPException(status_code=409, detail="already guessed this round")
    row = current_round(conn, lobby_id)
    if row is None:
        raise HTTPException(status_code=409, detail="current round is missing")
    answers = accepted_answers(conn, row.question_id, row.target_user_id)
    score = score_guess(body.guess_text, answers)
    try:
        guess_id = insert_guess(
            conn,
            lobby_id,
            user_id,
            row.round_number,
            body.guess_text,
            score,
        )
    except UniqueViolation:
        raise HTTPException(status_code=409, detail="already guessed this round") from None
    return {"guess_id": guess_id, "score": score}


@router.post(
    "/lobbies/{lobby_id}/advance",
    response_model=AdvanceResult,
    responses={
        401: {"description": "invalid token"},
        403: {"description": "Not authenticated, or only the host can advance"},
        404: {"description": "lobby not found"},
        409: {"description": "lobby is not playing"},
    },
)
def advance(
    lobby_id: int,
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Host moves to the next round, or marks the lobby done after the last one."""
    lobby = _lobby_or_404(conn, lobby_id)
    if lobby.host_user_id != user_id:
        raise HTTPException(status_code=403, detail="only the host can advance")
    if lobby.status != "playing":
        raise HTTPException(status_code=409, detail="lobby is not playing")
    if lobby.current_round < max_round(conn, lobby_id):
        nxt = lobby.current_round + 1
        set_current_round(conn, lobby_id, nxt)
        return {"status": "playing", "current_round": nxt}
    mark_lobby_done(conn, lobby_id)
    return {"status": "done", "current_round": lobby.current_round}


@router.get(
    "/lobbies/{lobby_id}/members",
    response_model=list[MemberRow],
    responses={
        401: {"description": "invalid token"},
        403: {"description": "Not authenticated, or not a member of this lobby"},
        404: {"description": "lobby not found"},
    },
)
def get_members(
    lobby_id: int,
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Members of a lobby. Host and join order. Scores are a separate route."""
    _lobby_or_404(conn, lobby_id)
    _require_member(conn, lobby_id, user_id)
    return [
        {
            "user_id": row.user_id,
            "username": row.username,
            "is_host": bool(row.is_host),
            "joined_at": row.joined_at,
        }
        for row in list_members(conn, lobby_id)
    ]


@router.get(
    "/lobbies/{lobby_id}/scores",
    response_model=list[ScoreRow],
    responses={
        401: {"description": "invalid token"},
        403: {"description": "Not authenticated, or not a member of this lobby"},
        404: {"description": "lobby not found"},
    },
)
def get_scores(
    lobby_id: int,
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Sum of each member's guess scores, sorted by username."""
    _lobby_or_404(conn, lobby_id)
    _require_member(conn, lobby_id, user_id)
    return [
        {
            "user_id": row.user_id,
            "username": row.username,
            "score": float(row.score),
        }
        for row in scoreboard(conn, lobby_id)
    ]
