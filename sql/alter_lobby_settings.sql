-- Apply once on an existing database that already has the Lobby table.
-- Fresh installs use schema.sql instead.

ALTER TABLE Lobby
    ADD COLUMN IF NOT EXISTS round_seconds INT NOT NULL DEFAULT 10;

ALTER TABLE Lobby
    ADD COLUMN IF NOT EXISTS max_rounds INT NOT NULL DEFAULT 5;

ALTER TABLE Lobby
    DROP CONSTRAINT IF EXISTS lobby_round_seconds_check;

ALTER TABLE Lobby
    ADD CONSTRAINT lobby_round_seconds_check
    CHECK (round_seconds IN (5, 10, 15));

ALTER TABLE Lobby
    DROP CONSTRAINT IF EXISTS lobby_max_rounds_check;

ALTER TABLE Lobby
    ADD CONSTRAINT lobby_max_rounds_check
    CHECK (max_rounds >= 1 AND max_rounds <= 20);
