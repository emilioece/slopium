"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../../lib/api";
import { loadSession, saveLobby } from "../../lib/session";
import type { Lobby, Round, Score } from "../../lib/types";
import { Shell } from "../shell";

export default function PlayPage() {
  const [token, setToken] = useState<string | null>(null);
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [round, setRound] = useState<Round | null>(null);
  const [guessText, setGuessText] = useState("");
  const [lastGuess, setLastGuess] = useState<string | null>(null);
  const [scores, setScores] = useState<Score[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const session = loadSession();
    setToken(session.token);
    setLobby(session.lobby);
  }, []);

  async function run(label: string, work: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await work();
      setMessage(label);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  function onRound() {
    if (!lobby) return;
    void run("round", async () => {
      setRound(await api<Round>(`/lobbies/${lobby.lobby_id}/round`, { token }));
    });
  }

  function onGuess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lobby) return;
    const guess = String(new FormData(event.currentTarget).get("guess_text") ?? "");
    void run("guessed", async () => {
      const body = await api<{ guess_id: number; score: number }>(
        `/lobbies/${lobby.lobby_id}/guesses`,
        { method: "POST", token, body: { guess_text: guess } },
      );
      setLastGuess(`score ${body.score}`);
    });
  }

  function onAdvance() {
    if (!lobby) return;
    void run("advanced", async () => {
      const body = await api<{ status: string; current_round: number }>(
        `/lobbies/${lobby.lobby_id}/advance`,
        { method: "POST", token },
      );
      const next = { ...lobby, status: body.status };
      setLobby(next);
      saveLobby(next);
      setLastGuess(null);
      setGuessText("");
    });
  }

  function onScores() {
    if (!lobby) return;
    void run("scores", async () => {
      setScores(
        await api<Score[]>(`/lobbies/${lobby.lobby_id}/scores`, { token }),
      );
    });
  }

  if (!token) {
    return (
      <Shell title="Play" status="not signed in">
        <p>
          <Link href="/">Log in</Link> first.
        </p>
      </Shell>
    );
  }

  if (!lobby) {
    return (
      <Shell title="Play" status="no lobby">
        <p>
          <Link href="/lobby">Host or join</Link> first.
        </p>
      </Shell>
    );
  }

  return (
    <Shell
      title="Play"
      status={`lobby ${lobby.lobby_id} code ${lobby.room_code} · ${lobby.status}`}
      message={message}
    >
      <fieldset disabled={busy}>
        <legend>Round</legend>
        <button type="button" onClick={onRound}>
          Refresh question
        </button>
        {round ? (
          <p>
            round {round.round_number}: {round.question}
          </p>
        ) : (
          <p>no question loaded</p>
        )}
        <form onSubmit={onGuess}>
          <label>
            guess
            <input
              name="guess_text"
              value={guessText}
              onChange={(event) => setGuessText(event.target.value)}
              required
            />
          </label>
          <button type="submit">Submit guess</button>
        </form>
        {lastGuess ? <p>{lastGuess}</p> : null}
        <button type="button" onClick={onAdvance}>
          Advance (host)
        </button>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Scores</legend>
        <button type="button" onClick={onScores}>
          Refresh scores
        </button>
        {scores.length === 0 ? (
          <p>no scores loaded</p>
        ) : (
          <ul>
            {scores.map((row) => (
              <li key={row.user_id}>
                {row.username}: {row.score}
              </li>
            ))}
          </ul>
        )}
      </fieldset>
    </Shell>
  );
}
