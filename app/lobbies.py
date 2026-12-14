import random
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Body, Depends, HTTPException
from psycopg import Connection
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, ConfigDict, Field

from app.deps import current_user_id, get_conn
from app.friend_mode import fill_player_placeholder, schedule_friend_rounds
from app.queries import (
    accepted_answers,
    add_member,
    current_round,
    delete_lobby,
    find_lobby,
    find_lobby_by_code,
    has_guess,
    insert_answer,
    insert_guess,
    insert_lobby,
    insert_round,
    is_member,
    list_members,
    mark_lobby_done,
    mark_lobby_playing,
    max_round,
    next_host_user_id,
    playable_questions,
    remove_member,
    reset_lobby_to_waiting,
    scoreboard,
    set_current_round,
    set_host,
    touch_round_started_at,
    update_lobby_settings,
)
from app.rooms import new_room_code
from app.scoring import score_guess

router = APIRouter()

# The target answers with no clock; once they lock in, everyone else guesses.
ANSWER_SECONDS = 0
GUESS_SECONDS = 30

RoundSeconds = Literal[5, 10, 15]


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


class StartRequest(BaseModel):
    mode: Literal["professor", "friend"] = "professor"
    model_config = ConfigDict(
        json_schema_extra={"examples": [{"mode": "friend"}]}
    )


class SettingsRequest(BaseModel):
    round_seconds: RoundSeconds = 10
    max_rounds: int = Field(default=5, ge=1, le=20)
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [{"max_rounds": 8}],
            "description": "The target answers untimed; guessing lasts 30s. round_seconds is kept for older clients.",
        }
    )


class LobbySummary(BaseModel):
    lobby_id: int
    room_code: str
    status: str
    current_round: int | None = None
    round_seconds: int = 10
    max_rounds: int = 5
    host_user_id: int | None = None


class StartedLobby(BaseModel):
    lobby_id: int
    status: str
    current_round: int
    mode: str


class RoundView(BaseModel):
    round_number: int
    question_id: int
    question: str
    target_user_id: int
    target_username: str
    you_are_target: bool
    awaiting_target: bool
    round_started_at: datetime
    answer_seconds: int
    guess_seconds: int
    round_seconds: int
    correct_answer: str | None = None


class GuessResult(BaseModel):
    guess_id: int
    score: float
    role: Literal["target", "guesser"] = "guesser"


class AdvanceResult(BaseModel):
    status: str
    current_round: int


class LeaveResult(BaseModel):
    left: bool
    lobby_deleted: bool
    new_host_user_id: int | None = None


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


def _require_host(lobby, user_id: int) -> None:
    if lobby.host_user_id != user_id:
        raise HTTPException(status_code=403, detail="only the host can do that")


def _summary(lobby) -> dict:
    return {
        "lobby_id": lobby.lobby_id,
        "room_code": lobby.room_code,
        "status": lobby.status,
        "current_round": lobby.current_round,
        "round_seconds": lobby.round_seconds,
        "max_rounds": lobby.max_rounds,
        "host_user_id": lobby.host_user_id,
    }


def _schedule_professor_rounds(conn: Connection, lobby_id: int, max_rounds: int) -> int:
    questions = list(playable_questions(conn))
    if not questions:
        raise HTTPException(
            status_code=409, detail="no questions with answers are loaded"
        )
    picks = random.sample(questions, k=min(max_rounds, len(questions)))
    for round_number, row in enumerate(picks, start=1):
        insert_round(
            conn, lobby_id, row.question_id, round_number, row.author_user_id
        )
    return len(picks)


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
            with conn.transaction():
                lobby_id = insert_lobby(conn, room_code, user_id)
        except UniqueViolation:
            continue
        add_member(conn, lobby_id, user_id)
        lobby = find_lobby(conn, lobby_id)
        return _summary(lobby)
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
        lobby = find_lobby(conn, lobby.lobby_id)
    return _summary(lobby)


@router.get(
    "/lobbies/{lobby_id}",
    response_model=LobbySummary,
    responses={
        401: {"description": "invalid token"},
        403: {"description": "Not authenticated, or not a member of this lobby"},
        404: {"description": "lobby not found"},
    },
)
def get_lobby(
    lobby_id: int,
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Lobby status for members. Use host_user_id to gate Start/Advance in the UI."""
    lobby = _lobby_or_404(conn, lobby_id)
    _require_member(conn, lobby_id, user_id)
    return _summary(lobby)


@router.post(
    "/lobbies/{lobby_id}/leave",
    response_model=LeaveResult,
    responses={
        401: {"description": "invalid token"},
        403: {"description": "Not authenticated, or not a member of this lobby"},
        404: {"description": "lobby not found"},
    },
)
def leave_lobby(
    lobby_id: int,
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Leave a lobby. Reassigns host if needed. Deletes the lobby when empty."""
    lobby = _lobby_or_404(conn, lobby_id)
    _require_member(conn, lobby_id, user_id)

    new_host: int | None = None
    if lobby.host_user_id == user_id:
        new_host = next_host_user_id(conn, lobby_id, user_id)
        if new_host is not None:
            set_host(conn, lobby_id, new_host)

    remove_member(conn, lobby_id, user_id)

    remaining = list_members(conn, lobby_id)
    if not remaining:
        delete_lobby(conn, lobby_id)
        return {"left": True, "lobby_deleted": True, "new_host_user_id": None}

    return {
        "left": True,
        "lobby_deleted": False,
        "new_host_user_id": new_host if lobby.host_user_id == user_id else None,
    }


@router.patch(
    "/lobbies/{lobby_id}/settings",
    response_model=LobbySummary,
    responses={
        401: {"description": "invalid token"},
        403: {"description": "Not authenticated, or only the host can change settings"},
        404: {"description": "lobby not found"},
        409: {"description": "lobby is not waiting"},
    },
)
def patch_lobby_settings(
    lobby_id: int,
    body: SettingsRequest,
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Host sets timer and round count while the lobby is waiting."""
    lobby = _lobby_or_404(conn, lobby_id)
    _require_member(conn, lobby_id, user_id)
    _require_host(lobby, user_id)
    if lobby.status != "waiting":
        raise HTTPException(status_code=409, detail="lobby is not waiting")
    update_lobby_settings(conn, lobby_id, body.round_seconds, body.max_rounds)
    return _summary(find_lobby(conn, lobby_id))


@router.post(
    "/lobbies/{lobby_id}/restart",
    response_model=LobbySummary,
    responses={
        401: {"description": "invalid token"},
        403: {"description": "Not authenticated, or only the host can restart"},
        404: {"description": "lobby not found"},
        409: {"description": "lobby is not finished"},
    },
)
def restart_lobby(
    lobby_id: int,
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Host clears rounds/guesses and returns everyone to the waiting lobby."""
    lobby = _lobby_or_404(conn, lobby_id)
    _require_member(conn, lobby_id, user_id)
    _require_host(lobby, user_id)
    if lobby.status != "done":
        raise HTTPException(status_code=409, detail="lobby is not finished")
    reset_lobby_to_waiting(conn, lobby_id)
    return _summary(find_lobby(conn, lobby_id))


@router.post(
    "/lobbies/{lobby_id}/start",
    response_model=StartedLobby,
    responses={
        401: {"description": "invalid token"},
        403: {"description": "Not authenticated, or only the host can start"},
        404: {"description": "lobby not found"},
        409: {
            "description": "lobby has already started, or no questions available for the mode"
        },
    },
)
def start_lobby(
    lobby_id: int,
    body: StartRequest = Body(default_factory=StartRequest),
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Host starts the game. mode=professor uses seeded Q&A; mode=friend picks {player} rounds."""
    mode = body.mode
    lobby = _lobby_or_404(conn, lobby_id)
    _require_host(lobby, user_id)
    if lobby.status != "waiting":
        raise HTTPException(status_code=409, detail="lobby has already started")

    if mode == "friend":
        try:
            schedule_friend_rounds(conn, lobby_id, round_count=lobby.max_rounds)
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None
    else:
        _schedule_professor_rounds(conn, lobby_id, lobby.max_rounds)

    mark_lobby_playing(conn, lobby_id)
    return {
        "lobby_id": lobby_id,
        "status": "playing",
        "current_round": 1,
        "mode": mode,
    }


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
    """Current question for members. The answer is revealed after you guess or time runs out."""
    lobby = _lobby_or_404(conn, lobby_id)
    _require_member(conn, lobby_id, user_id)
    if lobby.status != "playing":
        raise HTTPException(status_code=409, detail="lobby is not playing")
    row = current_round(conn, lobby_id)
    if row is None:
        raise HTTPException(status_code=409, detail="current round is missing")
    answers = accepted_answers(conn, row.question_id, row.target_user_id)
    awaiting_target = len(answers) == 0
    phase_seconds = ANSWER_SECONDS if awaiting_target else GUESS_SECONDS
    started = row.round_started_at
    if started is not None and started.tzinfo is None:
        started = started.replace(tzinfo=timezone.utc)
    correct_answer = None
    if answers:
        elapsed = None
        if started is not None:
            elapsed = (datetime.now(timezone.utc) - started).total_seconds()
        if (
            row.target_user_id == user_id
            or has_guess(conn, lobby_id, row.round_number, user_id)
            or (elapsed is not None and elapsed >= GUESS_SECONDS)
        ):
            correct_answer = " / ".join(answers)
    return {
        "round_number": row.round_number,
        "question_id": row.question_id,
        "question": fill_player_placeholder(row.question, row.target_username),
        "target_user_id": row.target_user_id,
        "target_username": row.target_username,
        "you_are_target": row.target_user_id == user_id,
        "awaiting_target": awaiting_target,
        "round_started_at": started,
        "answer_seconds": ANSWER_SECONDS,
        "guess_seconds": GUESS_SECONDS,
        "round_seconds": phase_seconds,
        "correct_answer": correct_answer,
    }


@router.post(
    "/lobbies/{lobby_id}/guesses",
    status_code=201,
    response_model=GuessResult,
    responses={
        401: {"description": "invalid token"},
        403: {"description": "Not authenticated, or not a member of this lobby"},
        404: {"description": "lobby not found"},
        409: {
            "description": "lobby is not playing, already guessed, or waiting for target"
        },
    },
)
def guess(
    lobby_id: int,
    body: GuessRequest,
    conn: Connection = Depends(get_conn),
    user_id: int = Depends(current_user_id),
):
    """Submit one guess for the current round. In friend mode the target locks the answer first."""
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
    is_target = row.target_user_id == user_id

    if not answers:
        if not is_target:
            raise HTTPException(
                status_code=409,
                detail="waiting for target to answer",
            )
        insert_answer(conn, row.question_id, user_id, body.guess_text)
        # Start the guess-phase clock for everyone else.
        touch_round_started_at(conn, lobby_id, row.round_number)
        # Record the lock with no points; the subject does not guess this round.
        score = 0.0
        role: Literal["target", "guesser"] = "target"
    else:
        if is_target:
            raise HTTPException(
                status_code=409,
                detail="target cannot guess this round",
            )
        score = score_guess(body.guess_text, answers)
        role = "guesser"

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
    return {"guess_id": guess_id, "score": score, "role": role}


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
    _require_host(lobby, user_id)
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
