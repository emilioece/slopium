"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { loadSession, saveLobby } from "../../lib/session";
import type { Lobby, Member, Round, Score } from "../../lib/types";
import { Shell } from "../shell";
import styles from "../page.module.css";

const ROUND_SECONDS = Number(
  process.env.NEXT_PUBLIC_ROUND_SECONDS ?? process.env.NEXT_PUBLIC_ROUND_SECONDS_TEST ?? 10,
);

export default function PlayPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [round, setRound] = useState<Round | null>(null);
  const [guessText, setGuessText] = useState("");
  const [lastGuess, setLastGuess] = useState<string | null>(null);
  const [scores, setScores] = useState<Score[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(0);

  useEffect(() => {
    const session = loadSession();
    setToken(session.token);
    setUsername(session.username);
    setLobby(session.lobby);
  }, []);

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  const iAmHost = useMemo(() => {
    if (!username) return false;
    return members.some((member) => member.username === username && member.is_host);
  }, [members, username]);

  const secondsLeft = useMemo(() => {
    if (!nowMs || !round?.round_started_at) return null;
    const started = Date.parse(round.round_started_at);
    if (Number.isNaN(started)) return null;
    const elapsed = (nowMs - started) / 1000;
    return Math.max(0, Math.ceil(ROUND_SECONDS - elapsed));
  }, [round?.round_started_at, nowMs]);

  const gameOver = lobby?.status === "done";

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
        const summary = await api<Lobby>(`/lobbies/${lobby!.lobby_id}`, { token });
        if (!cancelled) {
          setLobby(summary);
          saveLobby(summary);
        }
      } catch {
        // Keep last lobby.
      }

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

      try {
        const rows = await api<Member[]>(`/lobbies/${lobby!.lobby_id}/members`, {
          token,
        });
        if (!cancelled) setMembers(rows);
      } catch {
        // Keep last members.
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
  }, [token, lobby?.lobby_id, lobby?.status, router]);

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
      const body = await api<{ guess_id: number; score: number; role: string }>(
        `/lobbies/${lobby.lobby_id}/guesses`,
        { method: "POST", token, body: { guess_text: guess } },
      );
      setLastGuess(
        body.role === "target"
          ? `answer locked · score ${body.score}`
          : `score ${body.score}`,
      );
      await refreshRound(lobby, token);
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
      const next = { ...lobby, status: body.status, current_round: body.current_round };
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
      <Shell title="Play" status="Sign in to join a round.">
        <p className={styles.prose}>
          <Link href="/">Log in</Link> first.
        </p>
      </Shell>
    );
  }

  if (!lobby) {
    return (
      <Shell title="Play" status="No room yet.">
        <p className={styles.prose}>
          <Link href="/lobby">Host or join</Link> first.
        </p>
      </Shell>
    );
  }

  const guessDisabled =
    busy ||
    lobby.status !== "playing" ||
    !round ||
    (round.awaiting_target && !round.you_are_target);

  return (
    <Shell
      title={
        gameOver ? "Game over" : (round?.question ?? "Play")
      }
      status={
        lobby.status === "playing"
          ? `Round ${round?.round_number ?? lobby.current_round ?? "—"} · ${lobby.room_code}`
          : `${lobby.room_code} · ${lobby.status}`
      }
      message={message}
    >
      {gameOver ? (
        <p className={styles.prose}>Final scores below. Thanks for playing.</p>
      ) : null}
      {!gameOver && secondsLeft !== null ? (
        <p
          className={styles.timer}
          data-done={secondsLeft === 0 ? "true" : "false"}
          data-urgent={secondsLeft > 0 && secondsLeft <= 3 ? "true" : "false"}
          aria-live="polite"
        >
          <span className={styles.timerValue}>{secondsLeft}</span>
          <span className={styles.timerMeta}>
            {secondsLeft === 0 ? "Time’s up · waiting for host" : "seconds left"}
          </span>
        </p>
      ) : null}
      {!gameOver && round ? (
        <p className={styles.about}>
          about {round.target_username}
          {round.you_are_target ? " · you are the target" : ""}
          {round.awaiting_target ? " · waiting for their answer" : " · guessing open"}
        </p>
      ) : null}
      {!gameOver && !round ? <p className={styles.prose}>Loading question…</p> : null}
      {!gameOver ? (
        <>
          <form className={styles.form} onSubmit={onGuess}>
            <label className={styles.field}>
              <span className={styles.label}>
                {round?.you_are_target && round.awaiting_target ? "Your answer" : "Guess"}
              </span>
              <input
                className={styles.control}
                name="guess_text"
                value={guessText}
                onChange={(event) => setGuessText(event.target.value)}
                required
                disabled={guessDisabled}
              />
            </label>
            <div className={styles.actions}>
              <button className={styles.primary} type="submit" disabled={guessDisabled}>
                {round?.you_are_target && round.awaiting_target
                  ? "Lock answer"
                  : "Submit guess"}
              </button>
            </div>
          </form>
          {lastGuess ? <p className={styles.result}>{lastGuess}</p> : null}
          {iAmHost ? (
            <div className={styles.actions}>
              <button
                className={styles.quiet}
                type="button"
                onClick={onAdvance}
                disabled={busy || lobby.status !== "playing"}
              >
                Advance (host)
              </button>
            </div>
          ) : (
            <p className={styles.prose}>Only the leader can advance.</p>
          )}
        </>
      ) : null}
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>{gameOver ? "Final scores" : "Scores"}</h2>
        {scores.length === 0 ? (
          <p className={styles.prose}>Loading scores…</p>
        ) : (
          <ul className={styles.scores}>
            {scores.map((row) => (
              <li
                key={row.user_id}
                className={`${styles.scoreRow} ${row.username === username ? styles.me : ""}`}
              >
                <span>
                  {row.username}
                  {row.username === username ? (
                    <span className={styles.youMark}> you</span>
                  ) : null}
                </span>
                <span className={styles.scoreValue}>{row.score}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {gameOver ? (
        <div className={styles.actions}>
          <Link className={styles.primary} href="/lobby">
            Back to lobby
          </Link>
        </div>
      ) : null}
    </Shell>
  );
}
