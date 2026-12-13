"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { loadSession, saveLobby } from "../../lib/session";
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

  useEffect(() => {
    const session = loadSession();
    setToken(session.token);
    setUsername(session.username);
    setLobby(session.lobby);
    if (session.lobby) {
      setRoomCode(session.lobby.room_code);
    }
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

  function onHost() {
    void run("hosted lobby", async () => {
      const body = await api<Lobby>("/lobbies", { method: "POST", token });
      setLobby(body);
      setRoomCode(body.room_code);
      saveLobby(body);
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
    });
  }

  function onMembers() {
    if (!lobby) return;
    void run("members", async () => {
      setMembers(
        await api<Member[]>(`/lobbies/${lobby.lobby_id}/members`, { token }),
      );
    });
  }

  function onStart() {
    if (!lobby) return;
    void run("started", async () => {
      const body = await api<{
        lobby_id: number;
        status: string;
        current_round: number;
      }>(`/lobbies/${lobby.lobby_id}/start`, { method: "POST", token });
      const next = { ...lobby, status: body.status };
      setLobby(next);
      saveLobby(next);
      router.push("/play");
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
          ? `${username} · lobby ${lobby.lobby_id} code ${lobby.room_code} · ${lobby.status}`
          : `${username} · no lobby`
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
        <button type="button" onClick={onMembers}>
          Refresh members
        </button>
        <button type="button" onClick={onStart}>
          Start (host)
        </button>
        {lobby ? <Link href="/play">Go to play</Link> : null}
        {members.length === 0 ? (
          <p>no members loaded</p>
        ) : (
          <ul>
            {members.map((member) => (
              <li key={member.user_id}>
                {member.username}
                {member.is_host ? " (host)" : ""}
              </li>
            ))}
          </ul>
        )}
      </fieldset>
    </Shell>
  );
}
