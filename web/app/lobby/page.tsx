"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { clearLobby, loadSession, saveLobby } from "../../lib/session";
import type { Lobby, Member } from "../../lib/types";
import { Shell } from "../shell";
import styles from "../page.module.css";

export default function LobbyPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState("");
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"friend" | "professor">("friend");
  const [assumeHost, setAssumeHost] = useState(false);

  useEffect(() => {
    const session = loadSession();
    setToken(session.token);
    setUsername(session.username);
    setLobby(session.lobby);
    if (session.lobby) {
      setRoomCode(session.lobby.room_code);
    }
  }, []);

  const iAmHost = useMemo(() => {
    if (!username) return false;
    const self = members.find((member) => member.username === username);
    if (self) return self.is_host;
    return assumeHost;
  }, [members, username, assumeHost]);

  const goPlay = useCallback(
    (active: Lobby) => {
      const next = { ...active, status: "playing" };
      setLobby(next);
      saveLobby(next);
      router.push("/play");
    },
    [router],
  );

  const refreshMembers = useCallback(
    async (activeLobby: Lobby, activeToken: string) => {
      const rows = await api<Member[]>(
        `/lobbies/${activeLobby.lobby_id}/members`,
        { token: activeToken },
      );
      setMembers(rows);
      return rows;
    },
    [],
  );

  useEffect(() => {
    if (!token || !lobby) {
      setMembers([]);
      return;
    }

    if (lobby.status === "playing" || lobby.status === "done") {
      router.push("/play");
      return;
    }

    let cancelled = false;

    async function pull() {
      try {
        const summary = await api<Lobby>(`/lobbies/${lobby!.lobby_id}`, { token });
        if (cancelled) return;
        setLobby(summary);
        saveLobby(summary);
        if (summary.status === "playing" || summary.status === "done") {
          goPlay(summary);
          return;
        }
      } catch {
        // Keep waiting.
      }

      try {
        const rows = await api<Member[]>(`/lobbies/${lobby!.lobby_id}/members`, {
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
  }, [token, lobby?.lobby_id, lobby?.status, goPlay, router]);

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
      setLobby(body);
      setRoomCode(body.room_code);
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
      setLobby(body);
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
      goPlay(lobby);
    });
  }

  function onLeave() {
    if (!lobby) return;
    void run("left lobby", async () => {
      await api(`/lobbies/${lobby.lobby_id}/leave`, { method: "POST", token });
      setAssumeHost(false);
      setLobby(null);
      setMembers([]);
      setRoomCode("");
      clearLobby();
    });
  }

  if (!token) {
    return (
      <Shell title="Lobby" status="Sign in to host or join a room.">
        <p className={styles.prose}>
          <Link href="/">Log in</Link> first.
        </p>
      </Shell>
    );
  }

  return (
    <Shell
      title="Lobby"
      status={lobby ? `Lobby ${lobby.lobby_id} · ${lobby.status}` : "Host a room or join with a code."}
      message={message}
    >
      {lobby ? (
        <div className={styles.codePlate}>
          <p className={styles.codeLabel}>Room code</p>
          <p className={styles.codeValue}>{lobby.room_code}</p>
          <p className={styles.codeMeta}>Share this so friends can join.</p>
        </div>
      ) : null}

      {!lobby ? (
        <form className={styles.form} onSubmit={onJoin}>
          <div className={styles.actions}>
            <button className={styles.primary} type="button" onClick={onHost} disabled={busy}>
              Host lobby
            </button>
          </div>
          <label className={styles.field}>
            <span className={styles.label}>Room code</span>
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
              Join lobby
            </button>
          </div>
        </form>
      ) : (
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Waiting room</h2>
          <p className={styles.prose}>
            Mode: {mode === "friend" ? "Friend (about a player)" : "Professor (seeded Q&A)"}
            {iAmHost ? "" : " · set by the leader"}
          </p>
          {iAmHost ? (
            <>
              <label className={styles.field}>
                <span className={styles.label}>Mode</span>
                <select
                  className={styles.control}
                  value={mode}
                  onChange={(event) =>
                    setMode(event.target.value === "professor" ? "professor" : "friend")
                  }
                  disabled={busy}
                >
                  <option value="friend">Friend — fav food / about a player</option>
                  <option value="professor">Professor — seeded Q&A</option>
                </select>
              </label>
              <div className={styles.actions}>
                <button className={styles.primary} type="button" onClick={onStart} disabled={busy}>
                  Start game
                </button>
              </div>
            </>
          ) : (
            <p className={styles.prose}>Waiting for the leader to start…</p>
          )}
          <div className={styles.actions}>
            <button className={styles.quiet} type="button" onClick={onLeave} disabled={busy}>
              Leave lobby
            </button>
          </div>
          <div>
            <p className={styles.codeMeta}>
              Players · {members.length}
              {username ? ` · you are ${username}` : ""}
            </p>
            {members.length === 0 ? (
              <p className={styles.prose}>Loading players…</p>
            ) : (
              <ul className={styles.people}>
                {members.map((member) => (
                  <li key={member.user_id} className={styles.person}>
                    <span>
                      {member.username}
                      {username && member.username === username ? (
                        <span className={styles.youMark}> you</span>
                      ) : null}
                    </span>
                    {member.is_host ? <span className={styles.badge}>Leader</span> : null}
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
