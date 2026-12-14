"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { clearLobby, loadSession, saveLobby } from "../../lib/session";
import type { Lobby, Member } from "../../lib/types";
import { Shell } from "../shell";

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
    return members.some((member) => member.username === username && member.is_host);
  }, [members, username]);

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
      setLobby(null);
      setMembers([]);
      setRoomCode("");
      clearLobby();
    });
  }

  if (!token) {
    return (
      <Shell title="Lobby" status="not signed in">
        <p>
          <Link href="/">Log in</Link> first.
        </p>
      </Shell>
    );
  }

  return (
    <Shell
      title="Lobby"
      status={
        lobby
          ? `lobby ${lobby.lobby_id} · code ${lobby.room_code} · ${lobby.status}`
          : "no lobby yet"
      }
      message={message}
    >
      <fieldset disabled={busy}>
        <legend>Join</legend>
        <button type="button" onClick={onHost}>
          Host lobby
        </button>
        <form onSubmit={onJoin}>
          <label>
            room code
            <input
              name="room_code"
              value={roomCode}
              onChange={(event) => setRoomCode(event.target.value.toUpperCase())}
              minLength={8}
              maxLength={8}
              required
            />
          </label>
          <button type="submit">Join lobby</button>
        </form>
      </fieldset>
      <fieldset disabled={busy || !lobby}>
        <legend>Waiting room</legend>
        {iAmHost ? (
          <>
            <label>
              mode
              <select
                value={mode}
                onChange={(event) =>
                  setMode(event.target.value === "professor" ? "professor" : "friend")
                }
              >
                <option value="friend">friend (fav food / {"{player}"})</option>
                <option value="professor">professor (seeded Q&A)</option>
              </select>
            </label>
            <button type="button" onClick={onStart}>
              Start (host)
            </button>
          </>
        ) : (
          <p>Waiting for the leader to start…</p>
        )}
        {lobby ? (
          <button type="button" onClick={onLeave}>
            Leave lobby
          </button>
        ) : null}
        <div>
          <p>
            Players{lobby ? ` · ${members.length}` : ""}
            {username ? ` · you are ${username}` : ""}
          </p>
          {!lobby ? (
            <p>Join or host a lobby to see who’s here.</p>
          ) : members.length === 0 ? (
            <p>Loading players…</p>
          ) : (
            <ul>
              {members.map((member) => (
                <li key={member.user_id}>
                  {member.username}
                  {member.is_host ? " — leader" : ""}
                  {username && member.username === username ? " (you)" : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      </fieldset>
    </Shell>
  );
}
