"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { loadSession, saveLobby } from "../../lib/session";
import type { Lobby, Round, Score } from "../../lib/types";
import { Shell } from "../shell";

export default function PlayPage() {
  const router = useRouter();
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

  const refreshRound = useCallback(
    async (activeLobby: Lobby, activeToken: string) => {
      const next = await api<Round>(`/lobbies/${activeLobby.lobby_id}/round`, {
        token: activeToken,
      });
      setRound((prev) => {
        if (!prev || prev.round_number !== next.round_number) {
          setLastGuess(null);
          setGuessText("");
        }
        return next;
      });
      return next;
    },
    [],
  );

  const refreshScores = useCallback(
    async (activeLobby: Lobby, activeToken: string) => {
      const rows = await api<Score[]>(`/lobbies/${activeLobby.lobby_id}/scores`, {
        token: activeToken,
      });
      setScores(rows);
      return rows;
    },
    [],
  );

  useEffect(() => {
    if (!token || !lobby) return;
    if (lobby.status === "waiting") {
      router.push("/lobby");
      return;
    }

    let cancelled = false;

    async function pull() {
      try {
        const nextRound = await api<Round>(`/lobbies/${lobby!.lobby_id}/round`, {
          token,
        });
        if (cancelled) return;
        setRound((prev) => {
          if (!prev || prev.round_number !== nextRound.round_number) {
            setLastGuess(null);
            setGuessText("");
          }
          return nextRound;
        });
      } catch {
        // Lobby may be done or not playing yet.
      }

      try {
        const rows = await api<Score[]>(`/lobbies/${lobby!.lobby_id}/scores`, {
          token,
        });
        if (!cancelled) setScores(rows);
      } catch {
        // Keep last scores.
      }
    }

    void pull();
    const timer = window.setInterval(() => {
      void pull();
    }, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [token, lobby, router]);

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

  function onGuess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lobby || !token) return;
    const guess = String(new FormData(event.currentTarget).get("guess_text") ?? "");
    void run("guessed", async () => {
      const body = await api<{ guess_id: number; score: number }>(
        `/lobbies/${lobby.lobby_id}/guesses`,
        { method: "POST", token, body: { guess_text: guess } },
      );
      setLastGuess(`score ${body.score}`);
      await refreshScores(lobby, token);
    });
  }

  function onAdvance() {
    if (!lobby || !token) return;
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
      if (body.status === "playing") {
        await refreshRound(next, token);
      }
      await refreshScores(next, token);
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
      <fieldset disabled={busy || lobby.status !== "playing"}>
        <legend>Round</legend>
        {round ? (
          <p>
            round {round.round_number}: {round.question}
          </p>
        ) : (
          <p>Loading question…</p>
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
        {scores.length === 0 ? (
          <p>Loading scores…</p>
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
