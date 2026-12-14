"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { clearLobby, saveLobby, useSession } from "../../lib/session";
import type { Lobby, Member } from "../../lib/types";
import { Shell } from "../shell";
import styles from "../page.module.css";

export default function LobbyPage() {
  const router = useRouter();
  const session = useSession();
  const token = session.token;
  const username = session.username;
  const lobby = session.lobby;
  const lobbyId = lobby?.lobby_id;
  const lobbyStatus = lobby?.status;

  const [roomCode, setRoomCode] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"friend" | "professor">("friend");
  const [roundSeconds, setRoundSeconds] = useState<5 | 10 | 15>(10);
  const [maxRounds, setMaxRounds] = useState(5);
  const [assumeHost, setAssumeHost] = useState(false);

  const seatedMembers = useMemo(
    () => (lobby ? members : []),
    [lobby, members],
  );

  const iAmHost = useMemo(() => {
    if (!username) return false;
    const self = seatedMembers.find((member) => member.username === username);
    if (self) return self.is_host;
    return assumeHost;
  }, [seatedMembers, username, assumeHost]);

  const goPlay = useCallback(
    (active: Lobby) => {
      saveLobby({ ...active, status: "playing" });
      router.push("/play");
    },
    [router],
  );

  const refreshMembers = useCallback(async (activeLobby: Lobby, activeToken: string) => {
    const rows = await api<Member[]>(`/lobbies/${activeLobby.lobby_id}/members`, {
      token: activeToken,
    });
    setMembers(rows);
    return rows;
  }, []);

  useEffect(() => {
    if (!token || lobbyId == null) {
      return;
    }

    if (lobbyStatus === "playing" || lobbyStatus === "done") {
      router.push("/play");
      return;
    }

    let cancelled = false;

    async function pull() {
      try {
        const summary = await api<Lobby>(`/lobbies/${lobbyId}`, { token });
        if (cancelled) return;
        saveLobby(summary);
        if (summary.round_seconds === 5 || summary.round_seconds === 10 || summary.round_seconds === 15) {
          setRoundSeconds(summary.round_seconds);
        }
        if (typeof summary.max_rounds === "number") {
          setMaxRounds(summary.max_rounds);
        }
        if (summary.status === "playing" || summary.status === "done") {
          goPlay(summary);
          return;
        }
      } catch {
        // Keep waiting.
      }

      try {
        const rows = await api<Member[]>(`/lobbies/${lobbyId}/members`, {
          token,
        });
        if (!cancelled) setMembers(rows);
      } catch {
        // Keep the last good list if a poll fails.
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
  }, [token, lobbyId, lobbyStatus, goPlay, router]);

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

  function onHost() {
    void run("hosted lobby", async () => {
      const body = await api<Lobby>("/lobbies", { method: "POST", token });
      setAssumeHost(true);
      setRoomCode(body.room_code);
      setRoundSeconds(
        body.round_seconds === 5 || body.round_seconds === 15 ? body.round_seconds : 10,
      );
      setMaxRounds(body.max_rounds ?? 5);
      saveLobby(body);
      if (token) await refreshMembers(body, token);
    });
  }

  function onJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("room_code") ?? "");
    void run("joined lobby", async () => {
      const body = await api<Lobby>("/lobbies/join", {
        method: "POST",
        token,
        body: { room_code: code },
      });
      setAssumeHost(false);
      setRoomCode(body.room_code);
      saveLobby(body);
      if (body.status === "playing" || body.status === "done") {
        goPlay(body);
        return;
      }
      if (token) await refreshMembers(body, token);
    });
  }

  function onStart() {
    if (!lobby) return;
    void run("started", async () => {
      const settings = await api<Lobby>(`/lobbies/${lobby.lobby_id}/settings`, {
        method: "PATCH",
        token,
        body: { round_seconds: roundSeconds, max_rounds: maxRounds },
      });
      saveLobby(settings);
      await api<{
        lobby_id: number;
        status: string;
        current_round: number;
        mode: string;
      }>(`/lobbies/${lobby.lobby_id}/start`, {
        method: "POST",
        token,
        body: { mode },
      });
      goPlay({ ...settings, status: "playing", current_round: 1 });
    });
  }

  function onLeave() {
    if (!lobby) return;
    void run("left lobby", async () => {
      await api(`/lobbies/${lobby.lobby_id}/leave`, { method: "POST", token });
      setAssumeHost(false);
      setMembers([]);
      setRoomCode("");
      clearLobby();
    });
  }

  if (!token) {
    return (
      <Shell title="lobby" status="sign in to host or join a room.">
        <p className={styles.prose}>
          <Link href="/">log in</Link> first.
        </p>
      </Shell>
    );
  }

  return (
    <Shell
      title="lobby"
      status={
        lobby ? `lobby ${lobby.lobby_id} · ${lobby.status}` : "host a room or join with a code."
      }
      message={message}
    >
      {lobby ? (
        <div className={styles.codePlate}>
          <p className={styles.codeLabel}>room code</p>
          <p className={styles.codeValue}>{lobby.room_code}</p>
          <p className={styles.codeMeta}>share this so friends can join.</p>
        </div>
      ) : null}

      {!lobby ? (
        <form className={styles.form} onSubmit={onJoin}>
          <div className={styles.actions}>
            <button className={styles.primary} type="button" onClick={onHost} disabled={busy}>
              host lobby
            </button>
          </div>
          <label className={styles.field}>
            <span className={styles.label}>room code</span>
            <input
              className={`${styles.control} ${styles.codeInput}`}
              name="room_code"
              value={roomCode}
              onChange={(event) => setRoomCode(event.target.value.toUpperCase())}
              minLength={8}
              maxLength={8}
              required
              disabled={busy}
            />
          </label>
          <div className={styles.actions}>
            <button className={styles.quiet} type="submit" disabled={busy}>
              join lobby
            </button>
          </div>
        </form>
      ) : (
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>waiting room</h2>
          <p className={styles.prose}>
            mode: {mode === "friend" ? "friend (about a player)" : "professor (seeded q&a)"}
            {" · "}
            {roundSeconds}s timer · {maxRounds} rounds
            {iAmHost ? "" : " · set by the leader"}
          </p>
          {iAmHost ? (
            <>
              <label className={styles.field}>
                <span className={styles.label}>mode</span>
                <select
                  className={styles.control}
                  value={mode}
                  onChange={(event) =>
                    setMode(event.target.value === "professor" ? "professor" : "friend")
                  }
                  disabled={busy}
                >
                  <option value="friend">friend — fav food / about a player</option>
                  <option value="professor">professor — seeded q&a</option>
                </select>
              </label>
              <label className={styles.field}>
                <span className={styles.label}>round timer</span>
                <select
                  className={styles.control}
                  value={roundSeconds}
                  onChange={(event) =>
                    setRoundSeconds(Number(event.target.value) as 5 | 10 | 15)
                  }
                  disabled={busy}
                >
                  <option value={5}>5 seconds</option>
                  <option value={10}>10 seconds</option>
                  <option value={15}>15 seconds</option>
                </select>
              </label>
              <label className={styles.field}>
                <span className={styles.label}>rounds</span>
                <select
                  className={styles.control}
                  value={maxRounds}
                  onChange={(event) => setMaxRounds(Number(event.target.value))}
                  disabled={busy}
                >
                  {[3, 5, 8, 10, 12, 15].map((n) => (
                    <option key={n} value={n}>
                      {n} rounds
                    </option>
                  ))}
                </select>
              </label>
              <div className={styles.actions}>
                <button className={styles.primary} type="button" onClick={onStart} disabled={busy}>
                  start game
                </button>
              </div>
            </>
          ) : (
            <p className={styles.prose}>waiting for the leader to start…</p>
          )}
          <div className={styles.actions}>
            <button className={styles.quiet} type="button" onClick={onLeave} disabled={busy}>
              leave lobby
            </button>
          </div>
          <div>
            <p className={styles.codeMeta}>
              players · {seatedMembers.length}
              {username ? ` · you are ${username}` : ""}
            </p>
            {seatedMembers.length === 0 ? (
              <p className={styles.prose}>loading players…</p>
            ) : (
              <ul className={styles.people}>
                {seatedMembers.map((member) => (
                  <li key={member.user_id} className={styles.person}>
                    <span>
                      {member.username}
                      {username && member.username === username ? (
                        <span className={styles.youMark}> you</span>
                      ) : null}
                    </span>
                    {member.is_host ? <span className={styles.badge}>leader</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </Shell>
  );
}
