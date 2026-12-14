"""Game SQL. Client values are bound parameters, not pieces of the statement."""

from psycopg import Connection


def insert_guess(
    conn: Connection,
    lobby_id: int,
    user_id: int,
    round_number: int,
    guess_text: str,
    score: float | None,
) -> int:
    row = conn.execute(
        """
        INSERT INTO Guesses (
            lobby_id, user_id, round_number, guess_text, score
        )
        VALUES (%s, %s, %s, %s, %s)
        RETURNING guess_id
        """,
        (lobby_id, user_id, round_number, guess_text, score),
    ).fetchone()
    return row[0]


def get_guess_text(conn: Connection, guess_id: int) -> str:
    row = conn.execute(
        "SELECT guess_text FROM Guesses WHERE guess_id = %s",
        (guess_id,),
    ).fetchone()
    return row[0]


def count_users(conn: Connection) -> int:
    row = conn.execute("SELECT COUNT(*) FROM Users").fetchone()
    return row[0]


def insert_user(
    conn: Connection,
    username: str,
    password_hash: str,
    date_of_birth,
) -> int:
    row = conn.execute(
        """
        INSERT INTO Users (username, password_hash, date_of_birth)
        VALUES (%s, %s, %s)
        RETURNING user_id
        """,
        (username, password_hash, date_of_birth),
    ).fetchone()
    return row[0]


def find_user_by_username(conn: Connection, username: str):
    return conn.execute(
        """
        SELECT user_id, username, password_hash
        FROM Users
        WHERE username = %s
        """,
        (username,),
    ).fetchone()


def insert_lobby(conn: Connection, room_code: str, host_user_id: int) -> int:
    row = conn.execute(
        """
        INSERT INTO Lobby (room_code, host_user_id)
        VALUES (%s, %s)
        RETURNING lobby_id
        """,
        (room_code, host_user_id),
    ).fetchone()
    return row[0]


def add_member(conn: Connection, lobby_id: int, user_id: int) -> None:
    conn.execute(
        """
        INSERT INTO LobbyUsers (lobby_id, user_id)
        VALUES (%s, %s)
        """,
        (lobby_id, user_id),
    )


def remove_member(conn: Connection, lobby_id: int, user_id: int) -> None:
    conn.execute(
        """
        DELETE FROM LobbyUsers
        WHERE lobby_id = %s AND user_id = %s
        """,
        (lobby_id, user_id),
    )


def list_member_ids(conn: Connection, lobby_id: int) -> list[int]:
    rows = conn.execute(
        """
        SELECT user_id
        FROM LobbyUsers
        WHERE lobby_id = %s
        ORDER BY joined_at, user_id
        """,
        (lobby_id,),
    ).fetchall()
    return [row.user_id for row in rows]


def next_host_user_id(conn: Connection, lobby_id: int, excluding_user_id: int):
    row = conn.execute(
        """
        SELECT user_id
        FROM LobbyUsers
        WHERE lobby_id = %s
          AND user_id <> %s
        ORDER BY joined_at, user_id
        LIMIT 1
        """,
        (lobby_id, excluding_user_id),
    ).fetchone()
    return None if row is None else row.user_id


def set_host(conn: Connection, lobby_id: int, host_user_id: int) -> None:
    conn.execute(
        """
        UPDATE Lobby
        SET host_user_id = %s
        WHERE lobby_id = %s
        """,
        (host_user_id, lobby_id),
    )


def delete_lobby(conn: Connection, lobby_id: int) -> None:
    conn.execute("DELETE FROM Lobby WHERE lobby_id = %s", (lobby_id,))


def find_username(conn: Connection, user_id: int) -> str | None:
    row = conn.execute(
        "SELECT username FROM Users WHERE user_id = %s",
        (user_id,),
    ).fetchone()
    return None if row is None else row.username


def insert_answer(
    conn: Connection,
    question_id: int,
    author_user_id: int,
    answer_text: str,
) -> None:
    conn.execute(
        """
        INSERT INTO Answers (question_id, author_user_id, answer_text)
        VALUES (%s, %s, %s)
        ON CONFLICT (question_id, author_user_id, answer_text) DO NOTHING
        """,
        (question_id, author_user_id, answer_text),
    )


def find_lobby_by_code(conn: Connection, room_code: str):
    return conn.execute(
        """
        SELECT
            lobby_id,
            room_code,
            status,
            current_round,
            round_seconds,
            max_rounds,
            host_user_id
        FROM Lobby
        WHERE room_code = %s
        """,
        (room_code,),
    ).fetchone()


def find_lobby(conn: Connection, lobby_id: int):
    return conn.execute(
        """
        SELECT
            lobby_id,
            room_code,
            status,
            current_round,
            round_seconds,
            max_rounds,
            host_user_id
        FROM Lobby
        WHERE lobby_id = %s
        """,
        (lobby_id,),
    ).fetchone()


def update_lobby_settings(
    conn: Connection,
    lobby_id: int,
    round_seconds: int,
    max_rounds: int,
) -> None:
    conn.execute(
        """
        UPDATE Lobby
        SET round_seconds = %s, max_rounds = %s
        WHERE lobby_id = %s
        """,
        (round_seconds, max_rounds, lobby_id),
    )


def clear_lobby_rounds(conn: Connection, lobby_id: int) -> None:
    """Drop guesses and scheduled rounds so the lobby can wait again."""
    conn.execute(
        """
        UPDATE Lobby
        SET current_round = NULL
        WHERE lobby_id = %s
        """,
        (lobby_id,),
    )
    conn.execute("DELETE FROM Guesses WHERE lobby_id = %s", (lobby_id,))
    conn.execute("DELETE FROM LobbyQuestions WHERE lobby_id = %s", (lobby_id,))


def reset_lobby_to_waiting(conn: Connection, lobby_id: int) -> None:
    clear_lobby_rounds(conn, lobby_id)
    conn.execute(
        """
        UPDATE Lobby
        SET status = 'waiting'
        WHERE lobby_id = %s
        """,
        (lobby_id,),
    )


def list_members(conn: Connection, lobby_id: int):
    return conn.execute(
        """
        SELECT
            u.user_id,
            u.username,
            lu.joined_at,
            (u.user_id = l.host_user_id) AS is_host
        FROM LobbyUsers lu
        JOIN Users u ON u.user_id = lu.user_id
        JOIN Lobby l ON l.lobby_id = lu.lobby_id
        WHERE lu.lobby_id = %s
        ORDER BY lu.joined_at, u.username
        """,
        (lobby_id,),
    ).fetchall()


def is_member(conn: Connection, lobby_id: int, user_id: int) -> bool:
    found = conn.execute(
        """
        SELECT 1 FROM LobbyUsers
        WHERE lobby_id = %s AND user_id = %s
        """,
        (lobby_id, user_id),
    ).fetchone()
    return found is not None


def playable_questions(conn: Connection):
    return conn.execute(
        """
        SELECT q.question_id, MIN(a.author_user_id) AS author_user_id
        FROM Questions q
        JOIN Answers a ON a.question_id = q.question_id
        GROUP BY q.question_id
        ORDER BY q.question_id
        """
    ).fetchall()


def insert_round(
    conn: Connection,
    lobby_id: int,
    question_id: int,
    round_number: int,
    target_user_id: int,
) -> None:
    conn.execute(
        """
        INSERT INTO LobbyQuestions (
            lobby_id, question_id, round_number, target_user_id
        )
        VALUES (%s, %s, %s, %s)
        """,
        (lobby_id, question_id, round_number, target_user_id),
    )


def mark_lobby_playing(conn: Connection, lobby_id: int) -> None:
    conn.execute(
        """
        UPDATE Lobby
        SET status = 'playing', current_round = 1
        WHERE lobby_id = %s
        """,
        (lobby_id,),
    )
    touch_round_started_at(conn, lobby_id, 1)


def current_round(conn: Connection, lobby_id: int):
    return conn.execute(
        """
        SELECT
            lq.round_number,
            lq.question_id,
            q.question,
            lq.target_user_id,
            lq.round_started_at,
            u.username AS target_username
        FROM Lobby l
        JOIN LobbyQuestions lq
          ON lq.lobby_id = l.lobby_id
         AND lq.round_number = l.current_round
        JOIN Questions q ON q.question_id = lq.question_id
        JOIN Users u ON u.user_id = lq.target_user_id
        WHERE l.lobby_id = %s
        """,
        (lobby_id,),
    ).fetchone()


def accepted_answers(
    conn: Connection, question_id: int, author_user_id: int
) -> list[str]:
    rows = conn.execute(
        """
        SELECT answer_text
        FROM Answers
        WHERE question_id = %s
          AND author_user_id = %s
        """,
        (question_id, author_user_id),
    ).fetchall()
    return [row.answer_text for row in rows]


def has_guess(conn: Connection, lobby_id: int, round_number: int, user_id: int) -> bool:
    found = conn.execute(
        """
        SELECT 1 FROM Guesses
        WHERE lobby_id = %s
          AND round_number = %s
          AND user_id = %s
        """,
        (lobby_id, round_number, user_id),
    ).fetchone()
    return found is not None


def list_round_guesses(conn: Connection, lobby_id: int, round_number: int):
    return conn.execute(
        """
        SELECT
            g.user_id,
            u.username,
            g.guess_text,
            g.score
        FROM Guesses g
        JOIN Users u ON u.user_id = g.user_id
        WHERE g.lobby_id = %s
          AND g.round_number = %s
        ORDER BY u.username
        """,
        (lobby_id, round_number),
    ).fetchall()


def guesser_scores_for_round(
    conn: Connection, lobby_id: int, round_number: int, target_user_id: int
) -> list[float]:
    rows = conn.execute(
        """
        SELECT score
        FROM Guesses
        WHERE lobby_id = %s
          AND round_number = %s
          AND user_id <> %s
          AND score IS NOT NULL
        """,
        (lobby_id, round_number, target_user_id),
    ).fetchall()
    return [float(row.score) for row in rows]


def set_guess_score(
    conn: Connection,
    lobby_id: int,
    round_number: int,
    user_id: int,
    score: float,
) -> None:
    conn.execute(
        """
        UPDATE Guesses
        SET score = %s
        WHERE lobby_id = %s
          AND round_number = %s
          AND user_id = %s
        """,
        (score, lobby_id, round_number, user_id),
    )


def count_members_except(
    conn: Connection, lobby_id: int, excluding_user_id: int
) -> int:
    row = conn.execute(
        """
        SELECT COUNT(*)
        FROM LobbyUsers
        WHERE lobby_id = %s
          AND user_id <> %s
        """,
        (lobby_id, excluding_user_id),
    ).fetchone()
    return int(row[0])


def count_guesses_except(
    conn: Connection,
    lobby_id: int,
    round_number: int,
    excluding_user_id: int,
) -> int:
    row = conn.execute(
        """
        SELECT COUNT(*)
        FROM Guesses
        WHERE lobby_id = %s
          AND round_number = %s
          AND user_id <> %s
        """,
        (lobby_id, round_number, excluding_user_id),
    ).fetchone()
    return int(row[0])


def max_round(conn: Connection, lobby_id: int) -> int:
    row = conn.execute(
        """
        SELECT COALESCE(MAX(round_number), 0)
        FROM LobbyQuestions
        WHERE lobby_id = %s
        """,
        (lobby_id,),
    ).fetchone()
    return row[0]


def set_current_round(conn: Connection, lobby_id: int, round_number: int) -> None:
    conn.execute(
        """
        UPDATE Lobby
        SET current_round = %s
        WHERE lobby_id = %s
        """,
        (round_number, lobby_id),
    )
    touch_round_started_at(conn, lobby_id, round_number)


def touch_round_started_at(
    conn: Connection, lobby_id: int, round_number: int
) -> None:
    conn.execute(
        """
        UPDATE LobbyQuestions
        SET round_started_at = NOW()
        WHERE lobby_id = %s
          AND round_number = %s
        """,
        (lobby_id, round_number),
    )


def mark_lobby_done(conn: Connection, lobby_id: int) -> None:
    conn.execute(
        """
        UPDATE Lobby
        SET status = 'done'
        WHERE lobby_id = %s
        """,
        (lobby_id,),
    )


def scoreboard(conn: Connection, lobby_id: int):
    return conn.execute(
        """
        SELECT u.user_id, u.username, COALESCE(SUM(g.score), 0) AS score
        FROM LobbyUsers lu
        JOIN Users u ON u.user_id = lu.user_id
        LEFT JOIN Guesses g
          ON g.lobby_id = lu.lobby_id
         AND g.user_id = lu.user_id
        WHERE lu.lobby_id = %s
        GROUP BY u.user_id, u.username
        ORDER BY u.username
        """,
        (lobby_id,),
    ).fetchall()
