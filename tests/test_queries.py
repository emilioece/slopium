from fastapi.testclient import TestClient

from app.db import connect
from app.main import app
from app.queries import count_users, get_guess_text, insert_guess
from app.tokens import read_token

# Lecture-style injection classes. Each string is sent as a *bound* value.
# None of them is concatenated into the SQL text (see app/queries.py).
ATTACKS = {
    "tautology": "' OR '1'='1",
    "union": "' UNION SELECT password_hash FROM Users--",
    "piggyback": "'; DROP TABLE Users;--",
    "inference": "' AND 1=1--",
    "comment": "admin'--",
    "quote_escape": "'; DROP TABLE Guesses; SELECT '",
}


def _client(monkeypatch, database_url):
    monkeypatch.setenv("DATABASE_URL", database_url)
    monkeypatch.setenv("JWT_SECRET", "test-secret")
    return TestClient(app)


def _tables_still_queryable(conn) -> None:
    conn.execute("SELECT COUNT(*) FROM Users").fetchone()
    conn.execute("SELECT COUNT(*) FROM Lobby").fetchone()
    conn.execute("SELECT COUNT(*) FROM Questions").fetchone()
    conn.execute("SELECT COUNT(*) FROM Guesses").fetchone()


def test_login_and_register_keep_the_four_attack_strings_as_data(
    monkeypatch, database_url
):
    client = _client(monkeypatch, database_url)
    keeper = client.post(
        "/users",
        json={"username": "keeper", "password": "correct-password"},
    )
    assert keeper.status_code == 201
    keeper_id = keeper.json()["user_id"]

    rejected_password = client.post(
        "/login",
        json={"username": "keeper", "password": ATTACKS["tautology"]},
    )
    assert rejected_password.status_code == 401

    with connect(database_url) as conn:
        before = count_users(conn)

    for payload in ATTACKS.values():
        as_someone_else = client.post(
            "/login",
            json={"username": payload, "password": "correct-password"},
        )
        assert as_someone_else.status_code == 401

        created = client.post(
            "/users",
            json={"username": payload, "password": "correct-password"},
        )
        assert created.status_code == 201
        assert created.json()["username"] == payload

        logged_in = client.post(
            "/login",
            json={"username": payload, "password": "correct-password"},
        )
        assert logged_in.status_code == 200
        assert read_token(logged_in.json()["access_token"]) == created.json()["user_id"]
        assert read_token(logged_in.json()["access_token"]) != keeper_id

        wrong_password = client.post(
            "/login",
            json={"username": payload, "password": "other-password-1"},
        )
        assert wrong_password.status_code == 401

        with connect(database_url) as conn:
            rows = conn.execute(
                "SELECT username FROM Users WHERE username = %s",
                (payload,),
            ).fetchall()
        assert [row.username for row in rows] == [payload]

    with connect(database_url) as conn:
        assert count_users(conn) == before + len(ATTACKS)
        _tables_still_queryable(conn)


def test_room_code_tautology_does_not_match_a_lobby(monkeypatch, database_url):
    client = _client(monkeypatch, database_url)
    created_user = client.post(
        "/users",
        json={"username": "room-host", "password": "correct-password"},
    )
    assert created_user.status_code == 201
    logged_in = client.post(
        "/login",
        json={"username": "room-host", "password": "correct-password"},
    )
    assert logged_in.status_code == 200
    host = {"Authorization": f"Bearer {logged_in.json()['access_token']}"}

    created = client.post("/lobbies", headers=host)
    assert created.status_code == 201
    room_code = created.json()["room_code"]

    tautology = client.post(
        "/lobbies/join",
        headers=host,
        json={"room_code": "' OR 1=1"},
    )
    assert tautology.status_code == 404

    joined = client.post(
        "/lobbies/join",
        headers=host,
        json={"room_code": room_code},
    )
    assert joined.status_code == 200
    assert joined.json()["lobby_id"] == created.json()["lobby_id"]


def test_guess_text_stores_the_four_attack_strings(database_url):
    conn = connect(database_url)
    try:
        user_ids = []
        for index in range(len(ATTACKS)):
            user_ids.append(
                conn.execute(
                    """
                    INSERT INTO Users (username, password_hash)
                    VALUES (%s, %s)
                    RETURNING user_id
                    """,
                    (f"guess-host-{index}", "hash"),
                ).fetchone()[0]
            )
        topic_id = conn.execute(
            """
            INSERT INTO Topics (topic_name)
            VALUES (%s)
            RETURNING topic_id
            """,
            ("Injection",),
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
            ("SAFECODE", user_ids[0]),
        ).fetchone()[0]
        conn.execute(
            """
            INSERT INTO LobbyQuestions (
                lobby_id, question_id, round_number, target_user_id
            )
            VALUES (%s, %s, %s, %s)
            """,
            (lobby_id, question_id, 1, user_ids[0]),
        )
        users_before = count_users(conn)
        for user_id, payload in zip(user_ids, ATTACKS.values()):
            guess_id = insert_guess(conn, lobby_id, user_id, 1, payload, 0)
            assert get_guess_text(conn, guess_id) == payload
        assert count_users(conn) == users_before
        _tables_still_queryable(conn)
    finally:
        conn.rollback()
        conn.close()


def test_non_sql_shapes_are_rejected_before_a_query(monkeypatch, database_url):
    client = _client(monkeypatch, database_url)
    bad_date = client.post(
        "/users",
        json={
            "username": "dated",
            "password": "correct-password",
            "date_of_birth": "2020-01-01; DROP TABLE Users",
        },
    )
    assert bad_date.status_code == 422

    # Room codes are fixed length — classic payloads that are not 8 chars never hit SQL.
    created = client.post(
        "/users",
        json={"username": "id-checker", "password": "correct-password"},
    )
    assert created.status_code == 201
    logged_in = client.post(
        "/login",
        json={"username": "id-checker", "password": "correct-password"},
    )
    assert logged_in.status_code == 200
    header = {"Authorization": f"Bearer {logged_in.json()['access_token']}"}
    bad_id = client.get("/lobbies/not-an-int/round", headers=header)
    assert bad_id.status_code == 422
    oversized_join = client.post(
        "/lobbies/join",
        headers=header,
        json={"room_code": ATTACKS["union"]},
    )
    assert oversized_join.status_code == 422


def test_http_guess_and_second_order_username_stay_data(monkeypatch, database_url):
    """Attack strings as username + guess_text must not alter schema or other rows."""
    from scripts.load_demo import load_demo

    with connect(database_url) as conn:
        load_demo(conn)
        users_before = count_users(conn)

    client = _client(monkeypatch, database_url)
    # Second-order: username embeds an injection lecture string (unique per run).
    host_name = f"u-{ATTACKS['comment']}"[:50]
    guest_name = "safe-guest-sqli"
    for name in (host_name, guest_name):
        created = client.post(
            "/users",
            json={"username": name, "password": "correct-password"},
        )
        assert created.status_code == 201, name
        assert created.json()["username"] == name

    host_login = client.post(
        "/login",
        json={"username": host_name, "password": "correct-password"},
    )
    guest_login = client.post(
        "/login",
        json={"username": guest_name, "password": "correct-password"},
    )
    assert host_login.status_code == 200
    assert guest_login.status_code == 200
    host = {"Authorization": f"Bearer {host_login.json()['access_token']}"}
    guest = {"Authorization": f"Bearer {guest_login.json()['access_token']}"}

    lobby = client.post("/lobbies", headers=host)
    assert lobby.status_code == 201
    lobby_id = lobby.json()["lobby_id"]
    joined = client.post(
        "/lobbies/join",
        headers=guest,
        json={"room_code": lobby.json()["room_code"]},
    )
    assert joined.status_code == 200

    started = client.post(
        f"/lobbies/{lobby_id}/start",
        headers=host,
        json={"mode": "friend"},
    )
    assert started.status_code == 200

    round_host = client.get(f"/lobbies/{lobby_id}/round", headers=host)
    round_guest = client.get(f"/lobbies/{lobby_id}/round", headers=guest)
    assert round_host.status_code == 200
    assert round_guest.status_code == 200
    target_is_host = round_host.json()["you_are_target"]
    target_headers = host if target_is_host else guest
    guesser_headers = guest if target_is_host else host

    # Target locks an attack string as the answer (Answers INSERT uses %s).
    locked = client.post(
        f"/lobbies/{lobby_id}/guesses",
        headers=target_headers,
        json={"guess_text": ATTACKS["piggyback"]},
    )
    assert locked.status_code in (200, 201)
    assert locked.json()["role"] == "target"

    # Guesser submits another lecture payload; stored via bound INSERT.
    guessed = client.post(
        f"/lobbies/{lobby_id}/guesses",
        headers=guesser_headers,
        json={"guess_text": ATTACKS["union"]},
    )
    assert guessed.status_code in (200, 201)

    with connect(database_url) as conn:
        assert count_users(conn) == users_before + 2
        _tables_still_queryable(conn)
        stored = conn.execute(
            """
            SELECT guess_text FROM Guesses
            WHERE lobby_id = %s
            ORDER BY guess_id
            """,
            (lobby_id,),
        ).fetchall()
        texts = [row.guess_text for row in stored]
        assert ATTACKS["piggyback"] in texts
        assert ATTACKS["union"] in texts
        members = conn.execute(
            "SELECT username FROM Users WHERE username = %s",
            (host_name,),
        ).fetchall()
        assert [row.username for row in members] == [host_name]
