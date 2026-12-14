"""Load friend-question templates and schedule lobby rounds."""

from __future__ import annotations

import json
import random
from pathlib import Path

from psycopg import Connection

from app.queries import insert_round, list_member_ids

FRIEND_PATH = Path(__file__).resolve().parents[1] / "demo" / "friend_questions.json"
DEFAULT_FRIEND_ROUNDS = 2
PLACEHOLDER = "{player}"


def load_friend_templates(path: Path = FRIEND_PATH) -> list[dict]:
    data = json.loads(path.read_text(encoding="utf-8"))
    rows: list[dict] = []
    for topic in data.get("topics", []):
        topic_name = topic["topic_name"]
        for item in topic.get("questions", []):
            rows.append(
                {
                    "topic_name": topic_name,
                    "question": item["question"],
                }
            )
    return rows


def ensure_friend_question(conn: Connection, topic_name: str, question: str) -> int:
    topic_id = _topic_id(conn, topic_name)
    row = conn.execute(
        """
        SELECT question_id FROM Questions
        WHERE topic_id = %s AND question = %s
        """,
        (topic_id, question),
    ).fetchone()
    if row is not None:
        return row[0]
    return conn.execute(
        """
        INSERT INTO Questions (topic_id, question)
        VALUES (%s, %s)
        RETURNING question_id
        """,
        (topic_id, question),
    ).fetchone()[0]


def schedule_friend_rounds(
    conn: Connection,
    lobby_id: int,
    *,
    round_count: int = DEFAULT_FRIEND_ROUNDS,
) -> int:
    members = list_member_ids(conn, lobby_id)
    if len(members) < 2:
        raise ValueError("friend mode needs at least two lobby members")

    templates = load_friend_templates()
    if not templates:
        raise ValueError("friend question bank is empty")

    picks = random.sample(templates, k=min(round_count, len(templates)))
    targets = _cycle_targets(members, len(picks))

    for round_number, (template, target_user_id) in enumerate(
        zip(picks, targets), start=1
    ):
        question_id = ensure_friend_question(
            conn, template["topic_name"], template["question"]
        )
        insert_round(conn, lobby_id, question_id, round_number, target_user_id)
    return len(picks)


def fill_player_placeholder(question: str, username: str) -> str:
    return question.replace(PLACEHOLDER, username)


def _cycle_targets(member_ids: list[int], count: int) -> list[int]:
    order = list(member_ids)
    random.shuffle(order)
    return [order[i % len(order)] for i in range(count)]


def _topic_id(conn: Connection, topic_name: str) -> int:
    row = conn.execute(
        "SELECT topic_id FROM Topics WHERE topic_name = %s",
        (topic_name,),
    ).fetchone()
    if row is not None:
        return row[0]
    return conn.execute(
        "INSERT INTO Topics (topic_name) VALUES (%s) RETURNING topic_id",
        (topic_name,),
    ).fetchone()[0]
