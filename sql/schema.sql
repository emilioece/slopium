-- Users: one row per person. user_id is the primary key.
-- username is a candidate key. The hash and date of birth describe that person only.
CREATE TABLE Users (
    user_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    date_of_birth DATE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Lobby: one row per game. room_code is a candidate key.
-- host_user_id points at Users. The host's name is not copied here.
-- current_round is null while the lobby is waiting. Once rounds exist, it
-- must be a real (lobby_id, round_number) in LobbyQuestions.
-- round_seconds and max_rounds are host settings for the next start.
CREATE TABLE Lobby (
    lobby_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_code VARCHAR(8) NOT NULL UNIQUE,
    status VARCHAR(10) NOT NULL DEFAULT 'waiting'
        CHECK (status IN ('waiting', 'playing', 'done')),
    current_round INT,
    round_seconds INT NOT NULL DEFAULT 10
        CHECK (round_seconds IN (5, 10, 15)),
    max_rounds INT NOT NULL DEFAULT 5
        CHECK (max_rounds >= 1 AND max_rounds <= 20),
    host_user_id INT NOT NULL REFERENCES Users(user_id),
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Membership is its own row. joined_at depends on the pair, not on the lobby
-- alone and not on the user alone, so this is in 2NF.
CREATE TABLE LobbyUsers (
    lobby_id INT NOT NULL REFERENCES Lobby(lobby_id) ON DELETE CASCADE,
    user_id INT NOT NULL REFERENCES Users(user_id) ON DELETE CASCADE,
    joined_at TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (lobby_id, user_id)
);

-- Topic name is stored once. Questions keep topic_id, not a copy of the name.
CREATE TABLE Topics (
    topic_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    topic_name VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE Questions (
    question_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    topic_id INT NOT NULL REFERENCES Topics(topic_id),
    question TEXT NOT NULL
);

-- Each accepted phrasing is its own row (1NF). The author is author_user_id,
-- not a copied username. The same author cannot repeat one phrasing.
CREATE TABLE Answers (
    answer_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    question_id INT NOT NULL REFERENCES Questions(question_id) ON DELETE CASCADE,
    author_user_id INT NOT NULL REFERENCES Users(user_id),
    answer_text VARCHAR(255) NOT NULL,
    UNIQUE (question_id, author_user_id, answer_text)
);

-- One question per round. question_id and target_user_id depend on the whole
-- primary key (lobby_id, round_number). The question text stays on Questions.
-- A question is scheduled at most once in a lobby.
CREATE TABLE LobbyQuestions (
    lobby_id INT NOT NULL REFERENCES Lobby(lobby_id) ON DELETE CASCADE,
    question_id INT NOT NULL REFERENCES Questions(question_id),
    round_number INT NOT NULL,
    target_user_id INT NOT NULL REFERENCES Users(user_id),
    -- Shared clock for client countdown; host still advances manually.
    round_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (lobby_id, round_number),
    UNIQUE (lobby_id, question_id)
);

-- A guess does not store question_id. (lobby_id, round_number) already
-- determines the question through LobbyQuestions, so copying it would be a
-- partial dependency. score is the result recorded for this guess.
CREATE TABLE Guesses (
    guess_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    lobby_id INT NOT NULL REFERENCES Lobby(lobby_id) ON DELETE CASCADE,
    user_id INT NOT NULL REFERENCES Users(user_id),
    round_number INT NOT NULL,
    guess_text VARCHAR(255) NOT NULL,
    score NUMERIC,
    guessed_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (lobby_id, round_number, user_id),
    FOREIGN KEY (lobby_id, round_number)
        REFERENCES LobbyQuestions (lobby_id, round_number) ON DELETE CASCADE,
    CHECK (score IS NULL OR (score >= 0 AND score <= 100))
);

ALTER TABLE Lobby
    ADD CONSTRAINT lobby_current_round_fkey
    FOREIGN KEY (lobby_id, current_round)
    REFERENCES LobbyQuestions (lobby_id, round_number);
