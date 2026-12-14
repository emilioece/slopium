import psycopg
import pytest


def _round(conn):
    user_id = conn.execute(
        """
        INSERT INTO Users (username, password_hash)
        VALUES (%s, %s)
        RETURNING user_id
        """,
        ("host", "hash"),
    ).fetchone()[0]
    topic_id = conn.execute(
        "INSERT INTO Topics (topic_name) VALUES (%s) RETURNING topic_id",
        ("Databases",),
    ).fetchone()[0]
    question_id = conn.execute(
        """
        INSERT INTO Questions (topic_id, question)
        VALUES (%s, %s)
        RETURNING question_id
        """,
        (topic_id, "What identifies a row?"),
    ).fetchone()[0]
    lobby_id = conn.execute(
        """
        INSERT INTO Lobby (room_code, host_user_id)
        VALUES (%s, %s)
        RETURNING lobby_id
        """,
        ("ROOMCODE", user_id),
    ).fetchone()[0]
    conn.execute(
        """
        INSERT INTO LobbyQuestions (
            lobby_id, question_id, round_number, target_user_id
        )
        VALUES (%s, %s, %s, %s)
        """,
        (lobby_id, question_id, 1, user_id),
    )
    return user_id, lobby_id, question_id


def _guess(conn, user_id, lobby_id, text, score):
    conn.execute(
        """
        INSERT INTO Guesses (
            lobby_id, user_id, round_number, guess_text, score
        )
        VALUES (%s, %s, %s, %s, %s)
        """,
        (lobby_id, user_id, 1, text, score),
    )


def test_rejects_invalid_round_seconds(db):
    user_id = db.execute(
        """
        INSERT INTO Users (username, password_hash)
        VALUES (%s, %s)
        RETURNING user_id
        """,
        ("host", "hash"),
    ).fetchone()[0]
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute(
            """
            INSERT INTO Lobby (room_code, host_user_id, round_seconds)
            VALUES (%s, %s, %s)
            """,
            ("ROOMCODE", user_id, 7),
        )


def test_rejects_unknown_lobby_status(db):
    user_id = db.execute(
        """
        INSERT INTO Users (username, password_hash)
        VALUES (%s, %s)
        RETURNING user_id
        """,
        ("host", "hash"),
    ).fetchone()[0]
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute(
            """
            INSERT INTO Lobby (room_code, status, host_user_id)
            VALUES (%s, %s, %s)
            """,
            ("ROOMCODE", "paused", user_id),
        )


def test_rejects_duplicate_room_code(db):
    user_id = db.execute(
        """
        INSERT INTO Users (username, password_hash)
        VALUES (%s, %s)
        RETURNING user_id
        """,
        ("host", "hash"),
    ).fetchone()[0]
    db.execute(
        "INSERT INTO Lobby (room_code, host_user_id) VALUES (%s, %s)",
        ("ROOMCODE", user_id),
    )
    with pytest.raises(psycopg.errors.UniqueViolation):
        db.execute(
            "INSERT INTO Lobby (room_code, host_user_id) VALUES (%s, %s)",
            ("ROOMCODE", user_id),
        )


def test_rejects_score_outside_zero_to_one_hundred(db):
    user_id, lobby_id, question_id = _round(db)
    with pytest.raises(psycopg.errors.CheckViolation):
        _guess(db, user_id, lobby_id, "too high", 101)
    db.rollback()

    user_id, lobby_id, question_id = _round(db)
    with pytest.raises(psycopg.errors.CheckViolation):
        _guess(db, user_id, lobby_id, "too low", -1)


def test_stores_a_guess_before_it_is_scored(db):
    user_id, lobby_id, question_id = _round(db)
    _guess(db, user_id, lobby_id, "primary key", None)
    score = db.execute(
        "SELECT score FROM Guesses WHERE lobby_id = %s AND user_id = %s",
        (lobby_id, user_id),
    ).fetchone()[0]
    assert score is None


def test_rejects_second_guess_in_the_same_round(db):
    user_id, lobby_id, question_id = _round(db)
    _guess(db, user_id, lobby_id, "first", 10)
    with pytest.raises(psycopg.errors.UniqueViolation):
        _guess(db, user_id, lobby_id, "second", 20)


def test_rejects_guess_for_a_missing_round(db):
    user_id, lobby_id, question_id = _round(db)
    with pytest.raises(psycopg.errors.ForeignKeyViolation):
        db.execute(
            """
            INSERT INTO Guesses (
                lobby_id, user_id, round_number, guess_text, score
            )
            VALUES (%s, %s, %s, %s, %s)
            """,
            (lobby_id, user_id, 9, "nobody asked", 0),
        )


def test_deleting_a_lobby_deletes_its_guesses(db):
    user_id, lobby_id, question_id = _round(db)
    _guess(db, user_id, lobby_id, "primary key", 100)
    before = db.execute(
        "SELECT COUNT(*) FROM Guesses WHERE lobby_id = %s",
        (lobby_id,),
    ).fetchone()[0]
    db.execute("DELETE FROM Lobby WHERE lobby_id = %s", (lobby_id,))
    after = db.execute(
        "SELECT COUNT(*) FROM Guesses WHERE lobby_id = %s",
        (lobby_id,),
    ).fetchone()[0]
    assert before == 1
    assert after == 0


def test_rejects_scheduling_one_question_twice(db):
    user_id, lobby_id, question_id = _round(db)
    with pytest.raises(psycopg.errors.UniqueViolation):
        db.execute(
            """
            INSERT INTO LobbyQuestions (
                lobby_id, question_id, round_number, target_user_id
            )
            VALUES (%s, %s, %s, %s)
            """,
            (lobby_id, question_id, 2, user_id),
        )


def test_rejects_a_current_round_that_was_not_scheduled(db):
    _user_id, lobby_id, _question_id = _round(db)
    with pytest.raises(psycopg.errors.ForeignKeyViolation):
        db.execute(
            "UPDATE Lobby SET current_round = %s WHERE lobby_id = %s",
            (9, lobby_id),
        )
