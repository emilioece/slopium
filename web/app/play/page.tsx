"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { clearLobby, saveLobby, useSession } from "../../lib/session";
import type { Lobby, Member, Round, Score } from "../../lib/types";
import { Shell } from "../shell";
import styles from "../page.module.css";

export default function PlayPage() {
  const router = useRouter();
  const session = useSession();
  const token = session.token;
  const username = session.username;
  const lobby = session.lobby;
  const lobbyId = lobby?.lobby_id;
  const lobbyStatus = lobby?.status;

  const [round, setRound] = useState<Round | null>(null);
  const [guessText, setGuessText] = useState("");
  const [lastGuess, setLastGuess] = useState<string | null>(null);
  const [scores, setScores] = useState<Score[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(0);

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 250);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, []);

  const iAmHost = useMemo(() => {
    if (!username) return false;
    return members.some((member) => member.username === username && member.is_host);
  }, [members, username]);

  const phaseSeconds = useMemo(() => {
    if (!round) return 15;
    if (round.awaiting_target) return round.answer_seconds ?? 10;
    return round.guess_seconds ?? round.round_seconds ?? 15;
  }, [round]);

  const secondsLeft = useMemo(() => {
    if (!nowMs || !round?.round_started_at) return null;
    const started = Date.parse(round.round_started_at);
    if (Number.isNaN(started)) return null;
    const elapsed = (nowMs - started) / 1000;
    return Math.max(0, Math.ceil(phaseSeconds - elapsed));
  }, [round, nowMs, phaseSeconds]);

  const gameOver = lobby?.status === "done";

  const refreshRound = useCallback(async (activeLobby: Lobby, activeToken: string) => {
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
  }, []);

  const refreshScores = useCallback(async (activeLobby: Lobby, activeToken: string) => {
    const rows = await api<Score[]>(`/lobbies/${activeLobby.lobby_id}/scores`, {
      token: activeToken,
    });
    setScores(rows);
    return rows;
  }, []);

  useEffect(() => {
    if (!token || lobbyId == null) return;
    if (lobbyStatus === "waiting") {
      router.push("/lobby");
      return;
    }

    let cancelled = false;

    async function pull() {
      try {
        const summary = await api<Lobby>(`/lobbies/${lobbyId}`, { token });
        if (cancelled) return;
        saveLobby(summary);
        if (summary.status === "waiting") {
          router.push("/lobby");
          return;
        }
      } catch {
        // Keep last lobby.
      }

      try {
        const nextRound = await api<Round>(`/lobbies/${lobbyId}/round`, {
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
        const rows = await api<Score[]>(`/lobbies/${lobbyId}/scores`, {
          token,
        });
        if (!cancelled) setScores(rows);
      } catch {
        // Keep last scores.
      }

      try {
        const rows = await api<Member[]>(`/lobbies/${lobbyId}/members`, {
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
  }, [token, lobbyId, lobbyStatus, router]);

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
      saveLobby(next);
      setLastGuess(null);
      setGuessText("");
      if (body.status === "playing") {
        await refreshRound(next, token);
      }
      await refreshScores(next, token);
    });
  }

  function onBackToLobby() {
    if (!lobby || !token) return;
    void run("back to lobby", async () => {
      const summary = await api<Lobby>(`/lobbies/${lobby.lobby_id}/restart`, {
        method: "POST",
        token,
      });
      saveLobby(summary);
      setRound(null);
      setScores([]);
      setLastGuess(null);
      setGuessText("");
      router.push("/lobby");
    });
  }

  function onLeave() {
    if (!lobby || !token) return;
    void run("left lobby", async () => {
      await api(`/lobbies/${lobby.lobby_id}/leave`, { method: "POST", token });
      clearLobby();
      setRound(null);
      setScores([]);
      setMembers([]);
      router.push("/lobby");
    });
  }

  if (!token) {
    return (
      <Shell title="play" status="sign in to join a round.">
        <p className={styles.prose}>
          <Link href="/">log in</Link> first.
        </p>
      </Shell>
    );
  }

  if (!lobby) {
    return (
      <Shell title="play" status="no room yet.">
        <p className={styles.prose}>
          <Link href="/lobby">host or join</Link> first.
        </p>
      </Shell>
    );
  }

  const targetWaiting =
    Boolean(round?.you_are_target) && round != null && !round.awaiting_target;
  const guessDisabled =
    busy ||
    lobby.status !== "playing" ||
    !round ||
    targetWaiting ||
    (round.awaiting_target && !round.you_are_target) ||
    (!round.awaiting_target && round.you_are_target);

  const timerLabel = round?.awaiting_target
    ? secondsLeft === 0
      ? "time’s up · waiting for answer"
      : "seconds to answer"
    : secondsLeft === 0
      ? "time’s up · waiting for host"
      : "seconds to guess";

  return (
    <Shell
      title={gameOver ? "game over" : (round?.question ?? "play")}
      status={
        lobby.status === "playing"
          ? `round ${round?.round_number ?? lobby.current_round ?? "—"} · ${lobby.room_code}`
          : `${lobby.room_code} · ${lobby.status}`
      }
      message={message}
    >
      {gameOver ? (
        <p className={styles.prose}>
          final scores below.
          {iAmHost
            ? " go back to the lobby to change rounds, mode, and start another game."
            : " waiting for the leader to return everyone to the lobby, or leave."}
        </p>
      ) : null}
      {!gameOver && secondsLeft !== null ? (
        <p
          className={styles.timer}
          data-done={secondsLeft === 0 ? "true" : "false"}
          data-urgent={secondsLeft > 0 && secondsLeft <= 3 ? "true" : "false"}
          aria-live="polite"
        >
          <span className={styles.timerValue}>{secondsLeft}</span>
          <span className={styles.timerMeta}>{timerLabel}</span>
        </p>
      ) : null}
      {!gameOver && round ? (
        <p className={styles.about}>
          about {round.target_username}
          {round.you_are_target ? " · you are the target" : ""}
          {round.awaiting_target
            ? " · waiting for their answer"
            : round.you_are_target
              ? " · answer locked · sit this guess out"
              : " · guessing open"}
        </p>
      ) : null}
      {!gameOver && !round ? <p className={styles.prose}>loading question…</p> : null}
      {!gameOver ? (
        <>
          {targetWaiting ? (
            <p className={styles.prose}>
              your answer is locked. others are guessing — you can’t guess about yourself.
            </p>
          ) : (
            <form className={styles.form} onSubmit={onGuess}>
              <label className={styles.field}>
                <span className={styles.label}>
                  {round?.you_are_target && round.awaiting_target ? "your answer" : "guess"}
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
                    ? "lock answer"
                    : "submit guess"}
                </button>
              </div>
            </form>
          )}
          {lastGuess ? <p className={styles.result}>{lastGuess}</p> : null}
          {iAmHost ? (
            <div className={styles.actions}>
              <button
                className={styles.quiet}
                type="button"
                onClick={onAdvance}
                disabled={busy || lobby.status !== "playing"}
              >
                advance (host)
              </button>
            </div>
          ) : (
            <p className={styles.prose}>only the leader can advance.</p>
          )}
        </>
      ) : null}
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>{gameOver ? "final scores" : "scores"}</h2>
        {scores.length === 0 ? (
          <p className={styles.prose}>loading scores…</p>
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
          {iAmHost ? (
            <button
              className={styles.primary}
              type="button"
              onClick={onBackToLobby}
              disabled={busy}
            >
              back to lobby
            </button>
          ) : (
            <p className={styles.prose}>leader will send everyone back to the lobby…</p>
          )}
          <button
            className={styles.quiet}
            type="button"
            onClick={onLeave}
            disabled={busy}
          >
            leave lobby
          </button>
        </div>
      ) : (
        <div className={styles.actions}>
          <button
            className={styles.quiet}
            type="button"
            onClick={onLeave}
            disabled={busy}
          >
            leave lobby
          </button>
        </div>
      )}
    </Shell>
  );
}
