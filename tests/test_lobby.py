import pytest
from fastapi.testclient import TestClient

from app.db import connect
from app.main import app
from scripts.load_demo import load_demo


def _client(monkeypatch, database_url):
    monkeypatch.setenv("DATABASE_URL", database_url)
    monkeypatch.setenv("JWT_SECRET", "test-secret")
    return TestClient(app)


def _register(client, username):
    created = client.post(
        "/users",
        json={"username": username, "password": "lobby-pass"},
    )
    assert created.status_code == 201
    logged_in = client.post(
        "/login",
        json={"username": username, "password": "lobby-pass"},
    )
    assert logged_in.status_code == 200
    return {"Authorization": f"Bearer {logged_in.json()['access_token']}"}


def test_players_guess_a_hidden_answer_and_the_scoreboard_matches_stored_scores(
    monkeypatch, database_url
):
    with connect(database_url) as conn:
        load_demo(conn)

    client = _client(monkeypatch, database_url)
    host = _register(client, "lobby-host")
    guest = _register(client, "lobby-guest")
    outsider = _register(client, "lobby-outsider")

    missing = client.post(
        "/lobbies/join",
        headers=guest,
        json={"room_code": "ZZZZZZZZ"},
    )
    assert missing.status_code == 404

    created = client.post("/lobbies", headers=host)
    assert created.status_code == 201
    lobby_id = created.json()["lobby_id"]
    room_code = created.json()["room_code"]
    assert len(room_code) == 8

    joined = client.post(
        "/lobbies/join",
        headers=guest,
        json={"room_code": room_code},
    )
    assert joined.status_code == 200
    assert joined.json()["lobby_id"] == lobby_id

    guest_start = client.post(f"/lobbies/{lobby_id}/start", headers=guest)
    assert guest_start.status_code == 403
    started = client.post(f"/lobbies/{lobby_id}/start", headers=host)
    assert started.status_code == 200
    assert started.json()["status"] == "playing"

    current = client.get(f"/lobbies/{lobby_id}/round", headers=host)
    assert current.status_code == 200
    body = current.json()
    assert {
        "round_number",
        "question_id",
        "question",
        "target_user_id",
        "target_username",
        "you_are_target",
        "awaiting_target",
        "round_started_at",
        "answer_seconds",
        "guess_seconds",
        "round_seconds",
        "revealed",
        "you_have_guessed",
        "guesses_in",
        "guesses_needed",
        "round_guesses",
    } <= set(body)
    assert body["answer_seconds"] == 0
    assert body["guess_seconds"] == 30
    assert body["round_seconds"] == 30
    assert body["awaiting_target"] is False
    assert body["revealed"] is False
    with connect(database_url) as conn:
        answers = [
            row.answer_text
            for row in conn.execute(
                """
                SELECT answer_text FROM Answers
                WHERE question_id = %s
                """,
                (body["question_id"],),
            ).fetchall()
        ]
    assert answers
    visible = json.dumps(body).lower()
    for answer in answers:
        assert answer.lower() not in visible

    blocked = client.post(
        f"/lobbies/{lobby_id}/guesses",
        headers=outsider,
        json={"guess_text": "atomicity"},
    )
    assert blocked.status_code == 403

    exact = client.post(
        f"/lobbies/{lobby_id}/guesses",
        headers=host,
        json={"guess_text": answers[0]},
    )
    assert exact.status_code == 201
    assert exact.json()["score"] == 100
    assert "answer" not in exact.json()

    again = client.post(
        f"/lobbies/{lobby_id}/guesses",
        headers=host,
        json={"guess_text": answers[0]},
    )
    assert again.status_code == 409

    other = client.post(
        f"/lobbies/{lobby_id}/guesses",
        headers=guest,
        json={"guess_text": "not-an-answer"},
    )
    assert other.status_code == 201
    assert other.json()["score"] < 100

    guest_advance = client.post(f"/lobbies/{lobby_id}/advance", headers=guest)
    assert guest_advance.status_code == 403

    summary = client.get(f"/lobbies/{lobby_id}", headers=host).json()
    scheduled_rounds = summary["max_rounds"]
    assert scheduled_rounds == 5
    seen = []
    finished = None
    for _ in range(scheduled_rounds):
        advanced = client.post(f"/lobbies/{lobby_id}/advance", headers=host)
        assert advanced.status_code == 200
        finished = advanced.json()
        if finished["status"] == "done":
            break
        seen.append(finished["current_round"])
    assert finished["status"] == "done"
    assert seen == list(range(2, scheduled_rounds + 1))

    scores = client.get(f"/lobbies/{lobby_id}/scores", headers=guest)
    assert scores.status_code == 200
    by_user = {row["user_id"]: row["score"] for row in scores.json()}
    with connect(database_url) as conn:
        stored = conn.execute(
            """
            SELECT user_id, COALESCE(SUM(score), 0) AS score
            FROM Guesses
            WHERE lobby_id = %s
            GROUP BY user_id
            """,
            (lobby_id,),
        ).fetchall()
        for row in stored:
            assert by_user[row.user_id] == pytest.approx(float(row.score))


def test_start_uses_questions_in_the_database(monkeypatch, database_url):
    with connect(database_url) as conn:
        conn.execute("UPDATE Lobby SET current_round = NULL")
        conn.execute(
            """
            TRUNCATE Guesses, LobbyQuestions, Answers, Questions, Topics
            RESTART IDENTITY CASCADE
            """
        )
        conn.commit()

    client = _client(monkeypatch, database_url)
    host = _register(client, "bank-host")
    created = client.post("/lobbies", headers=host)
    assert created.status_code == 201
    lobby_id = created.json()["lobby_id"]

    empty = client.post(f"/lobbies/{lobby_id}/start", headers=host)
    assert empty.status_code == 409
    assert empty.json()["detail"] == "no questions with answers are loaded"

    with connect(database_url) as conn:
        user_id = conn.execute(
            "SELECT user_id FROM Users WHERE username = %s",
            ("bank-host",),
        ).fetchone()[0]
        topic_id = conn.execute(
            "INSERT INTO Topics (topic_name) VALUES (%s) RETURNING topic_id",
            ("Normalization",),
        ).fetchone()[0]
        question_id = conn.execute(
            """
            INSERT INTO Questions (topic_id, question)
            VALUES (%s, %s)
            RETURNING question_id
            """,
            (topic_id, "What does 2NF remove?"),
        ).fetchone()[0]
        conn.execute(
            """
            INSERT INTO Answers (question_id, author_user_id, answer_text)
            VALUES (%s, %s, %s)
            """,
            (question_id, user_id, "partial dependency"),
        )
        conn.commit()

    started = client.post(f"/lobbies/{lobby_id}/start", headers=host)
    assert started.status_code == 200
    current = client.get(f"/lobbies/{lobby_id}/round", headers=host)
    assert current.status_code == 200
    assert current.json()["question"] == "What does 2NF remove?"


def test_members_lists_host_then_guest_and_rejects_outsiders(
    monkeypatch, database_url
):
    client = _client(monkeypatch, database_url)
    host = _register(client, "member-host")
    guest = _register(client, "member-guest")
    outsider = _register(client, "member-outsider")

    created = client.post("/lobbies", headers=host)
    assert created.status_code == 201
    lobby_id = created.json()["lobby_id"]

    missing_token = client.get(f"/lobbies/{lobby_id}/members")
    assert missing_token.status_code == 403

    missing_lobby = client.get("/lobbies/999999/members", headers=host)
    assert missing_lobby.status_code == 404

    forbidden = client.get(f"/lobbies/{lobby_id}/members", headers=outsider)
    assert forbidden.status_code == 403

    only_host = client.get(f"/lobbies/{lobby_id}/members", headers=host)
    assert only_host.status_code == 200
    host_rows = only_host.json()
    assert [row["username"] for row in host_rows] == ["member-host"]
    assert host_rows[0]["is_host"] is True
    assert "score" not in host_rows[0]
    assert "joined_at" in host_rows[0]

    joined = client.post(
        "/lobbies/join",
        headers=guest,
        json={"room_code": created.json()["room_code"]},
    )
    assert joined.status_code == 200

    both = client.get(f"/lobbies/{lobby_id}/members", headers=guest)
    assert both.status_code == 200
    assert [row["username"] for row in both.json()] == [
        "member-host",
        "member-guest",
    ]
    assert both.json()[0]["is_host"] is True
    assert both.json()[1]["is_host"] is False


def test_taken_room_code_is_retried(monkeypatch, database_url):
    client = _client(monkeypatch, database_url)
    host = _register(client, "retry-host")
    codes = iter(["SAMECODE", "SAMECODE", "OTHERCOD"])
    monkeypatch.setattr("app.lobbies.new_room_code", lambda: next(codes))

    first = client.post("/lobbies", headers=host)
    assert first.status_code == 201
    assert first.json()["room_code"] == "SAMECODE"

    second = client.post("/lobbies", headers=host)
    assert second.status_code == 201
    assert second.json()["room_code"] == "OTHERCOD"
    assert second.json()["lobby_id"] != first.json()["lobby_id"]

    scores = client.get(
        f"/lobbies/{second.json()['lobby_id']}/scores",
        headers=host,
    )
    assert scores.status_code == 200
    assert [row["username"] for row in scores.json()] == ["retry-host"]


def test_leave_reassigns_host_and_deletes_empty_lobby(monkeypatch, database_url):
    client = _client(monkeypatch, database_url)
    host = _register(client, "leave-host")
    guest = _register(client, "leave-guest")

    created = client.post("/lobbies", headers=host)
    lobby_id = created.json()["lobby_id"]
    room_code = created.json()["room_code"]
    client.post("/lobbies/join", headers=guest, json={"room_code": room_code})

    summary = client.get(f"/lobbies/{lobby_id}", headers=guest)
    assert summary.status_code == 200
    assert summary.json()["status"] == "waiting"
    assert summary.json()["host_user_id"] is not None

    left_host = client.post(f"/lobbies/{lobby_id}/leave", headers=host)
    assert left_host.status_code == 200
    assert left_host.json()["left"] is True
    assert left_host.json()["lobby_deleted"] is False
    assert left_host.json()["new_host_user_id"] is not None

    members = client.get(f"/lobbies/{lobby_id}/members", headers=guest)
    assert [row["username"] for row in members.json()] == ["leave-guest"]
    assert members.json()[0]["is_host"] is True

    left_guest = client.post(f"/lobbies/{lobby_id}/leave", headers=guest)
    assert left_guest.status_code == 200
    assert left_guest.json()["lobby_deleted"] is True

    gone = client.get(f"/lobbies/{lobby_id}", headers=guest)
    assert gone.status_code in (403, 404)


def test_friend_mode_target_answers_before_others_guess(monkeypatch, database_url):
    client = _client(monkeypatch, database_url)
    host = _register(client, "friend-host")
    guest = _register(client, "friend-guest")

    created = client.post("/lobbies", headers=host)
    lobby_id = created.json()["lobby_id"]
    client.post(
        "/lobbies/join",
        headers=guest,
        json={"room_code": created.json()["room_code"]},
    )

    alone = client.post("/lobbies", headers=host)
    alone_id = alone.json()["lobby_id"]
    alone_start = client.post(
        f"/lobbies/{alone_id}/start",
        headers=host,
        json={"mode": "friend"},
    )
    assert alone_start.status_code == 409

    started = client.post(
        f"/lobbies/{lobby_id}/start",
        headers=host,
        json={"mode": "friend"},
    )
    assert started.status_code == 200
    assert started.json()["mode"] == "friend"
    assert started.json()["current_round"] == 1

    host_round = client.get(f"/lobbies/{lobby_id}/round", headers=host).json()
    guest_round = client.get(f"/lobbies/{lobby_id}/round", headers=guest).json()
    assert host_round["awaiting_target"] is True
    assert guest_round["awaiting_target"] is True
    assert "{player}" not in host_round["question"]
    assert host_round["round_started_at"]
    assert host_round["you_are_target"] != guest_round["you_are_target"]

    target_headers = host if host_round["you_are_target"] else guest
    other_headers = guest if host_round["you_are_target"] else host

    blocked = client.post(
        f"/lobbies/{lobby_id}/guesses",
        headers=other_headers,
        json={"guess_text": "too early"},
    )
    assert blocked.status_code == 409
    assert blocked.json()["detail"] == "waiting for target to answer"

    locked = client.post(
        f"/lobbies/{lobby_id}/guesses",
        headers=target_headers,
        json={"guess_text": "tacos"},
    )
    assert locked.status_code == 201
    assert locked.json()["score"] == 0
    assert locked.json()["role"] == "target"

    open_round = client.get(f"/lobbies/{lobby_id}/round", headers=other_headers).json()
    assert open_round["awaiting_target"] is False
    assert open_round["revealed"] is False
    assert open_round["correct_answer"] is None
    assert open_round["round_seconds"] == 30
    assert open_round["guess_seconds"] == 30

    target_blocked = client.post(
        f"/lobbies/{lobby_id}/guesses",
        headers=target_headers,
        json={"guess_text": "trying to guess myself"},
    )
    assert target_blocked.status_code == 409

    scored = client.post(
        f"/lobbies/{lobby_id}/guesses",
        headers=other_headers,
        json={"guess_text": "tacos"},
    )
    assert scored.status_code == 201
    assert scored.json()["score"] == 100
    assert scored.json()["role"] == "guesser"
    assert scored.json()["subject_score"] == 100

    revealed = client.get(f"/lobbies/{lobby_id}/round", headers=host).json()
    assert revealed["revealed"] is True
    assert revealed["correct_answer"]
    by_user = {row["username"]: row for row in revealed["round_guesses"]}
    subject = by_user[host_round["target_username"]]
    assert subject["is_subject"] is True
    assert subject["score"] == 100
    guesser_row = next(row for row in revealed["round_guesses"] if not row["is_subject"])
    assert guesser_row["score"] == 100
    assert guesser_row["guess_text"] == "tacos"

    advanced = client.post(f"/lobbies/{lobby_id}/advance", headers=host)
    assert advanced.status_code == 200
    assert advanced.json()["status"] == "playing"
    assert advanced.json()["current_round"] == 2

    round_two = client.get(f"/lobbies/{lobby_id}/round", headers=host).json()
    assert round_two["round_number"] == 2
    assert round_two["awaiting_target"] is True
    assert round_two["round_seconds"] == 0
    assert round_two["answer_seconds"] == 0


def test_host_can_set_timer_rounds_and_restart_after_done(monkeypatch, database_url):
    with connect(database_url) as conn:
        load_demo(conn)

    client = _client(monkeypatch, database_url)
    host = _register(client, "settings-host")
    guest = _register(client, "settings-guest")

    created = client.post("/lobbies", headers=host)
    lobby_id = created.json()["lobby_id"]
    assert created.json()["round_seconds"] == 10
    assert created.json()["max_rounds"] == 5

    guest_settings = client.patch(
        f"/lobbies/{lobby_id}/settings",
        headers=guest,
        json={"round_seconds": 15, "max_rounds": 3},
    )
    assert guest_settings.status_code == 403

    settings = client.patch(
        f"/lobbies/{lobby_id}/settings",
        headers=host,
        json={"round_seconds": 15, "max_rounds": 3},
    )
    assert settings.status_code == 200
    assert settings.json()["round_seconds"] == 15
    assert settings.json()["max_rounds"] == 3

    client.post(
        "/lobbies/join",
        headers=guest,
        json={"room_code": created.json()["room_code"]},
    )
    started = client.post(
        f"/lobbies/{lobby_id}/start",
        headers=host,
        json={"mode": "professor"},
    )
    assert started.status_code == 200

    with connect(database_url) as conn:
        scheduled = conn.execute(
            "SELECT COUNT(*) FROM LobbyQuestions WHERE lobby_id = %s",
            (lobby_id,),
        ).fetchone()[0]
    assert scheduled == 3

    round_view = client.get(f"/lobbies/{lobby_id}/round", headers=host).json()
    assert round_view["answer_seconds"] == 10
    assert round_view["guess_seconds"] == 15
    assert round_view["round_seconds"] == 15

    for _ in range(3):
        advanced = client.post(f"/lobbies/{lobby_id}/advance", headers=host)
        assert advanced.status_code == 200
        if advanced.json()["status"] == "done":
            break
    assert advanced.json()["status"] == "done"

    guest_restart = client.post(f"/lobbies/{lobby_id}/restart", headers=guest)
    assert guest_restart.status_code == 403

    restarted = client.post(f"/lobbies/{lobby_id}/restart", headers=host)
    assert restarted.status_code == 200
    assert restarted.json()["status"] == "waiting"
    assert restarted.json()["current_round"] is None
    assert restarted.json()["round_seconds"] == 15
    assert restarted.json()["max_rounds"] == 3

    with connect(database_url) as conn:
        left = conn.execute(
            "SELECT COUNT(*) FROM LobbyQuestions WHERE lobby_id = %s",
            (lobby_id,),
        ).fetchone()[0]
        guesses = conn.execute(
            "SELECT COUNT(*) FROM Guesses WHERE lobby_id = %s",
            (lobby_id,),
        ).fetchone()[0]
    assert left == 0
    assert guesses == 0

    members = client.get(f"/lobbies/{lobby_id}/members", headers=guest)
    assert [row["username"] for row in members.json()] == [
        "settings-host",
        "settings-guest",
    ]

    again = client.post(
        f"/lobbies/{lobby_id}/start",
        headers=host,
        json={"mode": "friend"},
    )
    assert again.status_code == 200
    assert again.json()["status"] == "playing"
