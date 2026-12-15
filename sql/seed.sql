-- Realistic friend-mode seed for Slopium (PostgreSQL).
-- Apply after schema.sql. Demo login password for all seeded users: demo-password
-- (stored only as bcrypt hashes below — never plaintext in the Users table).
--
-- Professor-mode Q&A bank is not used for this submission; friend mode is the demo path.

BEGIN;

-- Fixed IDs so later INSERTs can reference them reliably.
INSERT INTO Users (user_id, username, password_hash, date_of_birth)
OVERRIDING SYSTEM VALUE VALUES
  (1, 'alice', '$2b$12$9XyXWw.cMOaHa.8P.eAS8e3PiUfoWgNMs5YMnc4yLg64NczG37hZi', '2001-06-02'),
  (2, 'bob',   '$2b$12$9XyXWw.cMOaHa.8P.eAS8e3PiUfoWgNMs5YMnc4yLg64NczG37hZi', '1999-11-20'),
  (3, 'cara',  '$2b$12$9XyXWw.cMOaHa.8P.eAS8e3PiUfoWgNMs5YMnc4yLg64NczG37hZi', '2000-03-14');

SELECT setval(pg_get_serial_sequence('Users', 'user_id'), 3);

INSERT INTO Topics (topic_id, topic_name)
OVERRIDING SYSTEM VALUE VALUES
  (1, 'Favorites'),
  (2, 'Life');

SELECT setval(pg_get_serial_sequence('Topics', 'topic_id'), 2);

INSERT INTO Questions (question_id, topic_id, question)
OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'What is {player}''s favorite food?'),
  (2, 1, 'What is {player}''s favorite drink?'),
  (3, 2, 'Where does {player} want to travel next?'),
  (4, 2, 'What is {player}''s dream job?');

SELECT setval(pg_get_serial_sequence('Questions', 'question_id'), 4);

-- Target (alice) locked answers for the sample game; extra phrasing shows 1NF.
INSERT INTO Answers (answer_id, question_id, author_user_id, answer_text)
OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 1, 'pizza'),
  (2, 1, 1, 'pepperoni pizza'),
  (3, 2, 1, 'matcha latte'),
  (4, 3, 1, 'japan'),
  (5, 3, 1, 'tokyo'),
  (6, 4, 1, 'game designer');

SELECT setval(pg_get_serial_sequence('Answers', 'answer_id'), 6);

-- Finished lobby hosted by bob; three members played two rounds about alice.
INSERT INTO Lobby (
    lobby_id, room_code, status, current_round,
    round_seconds, max_rounds, host_user_id
)
OVERRIDING SYSTEM VALUE VALUES
  (1, 'FRIEND01', 'waiting', NULL, 10, 2, 2);

INSERT INTO LobbyUsers (lobby_id, user_id) VALUES
  (1, 1),
  (1, 2),
  (1, 3);

INSERT INTO LobbyQuestions (
    lobby_id, question_id, round_number, target_user_id, round_started_at
) VALUES
  (1, 1, 1, 1, NOW() - INTERVAL '10 minutes'),
  (1, 3, 2, 1, NOW() - INTERVAL '5 minutes');

UPDATE Lobby
SET status = 'done', current_round = 2
WHERE lobby_id = 1;

SELECT setval(pg_get_serial_sequence('Lobby', 'lobby_id'), 1);

-- Target row scores subject bonus; guessers get embedding-style 0–100 scores.
INSERT INTO Guesses (
    guess_id, lobby_id, user_id, round_number, guess_text, score, guessed_at
)
OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 1, 1, 'pepperoni pizza', 80.00, NOW() - INTERVAL '9 minutes'),
  (2, 1, 2, 1, 'pepperoni pizza', 100.00, NOW() - INTERVAL '9 minutes'),
  (3, 1, 3, 1, 'sushi', 0.00, NOW() - INTERVAL '9 minutes'),
  (4, 1, 1, 2, 'japan', 80.00, NOW() - INTERVAL '4 minutes'),
  (5, 1, 2, 2, 'japan', 100.00, NOW() - INTERVAL '4 minutes'),
  (6, 1, 3, 2, 'tokyo', 100.00, NOW() - INTERVAL '4 minutes');

SELECT setval(pg_get_serial_sequence('Guesses', 'guess_id'), 6);

COMMIT;
