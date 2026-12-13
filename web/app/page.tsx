"use client";

import { FormEvent, useState } from "react";
import { api } from "../lib/api";
import styles from "./page.module.css";

type Member = {
  user_id: number;
  username: string;
  is_host: boolean;
  joined_at: string;
};

type Score = {
  user_id: number;
  username: string;
  score: number;
};

type Round = {
  round_number: number;
  question_id: number;
  question: string;
};

type Lobby = {
  lobby_id: number;
  room_code: string;
  status: string;
};

export default function Home() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [signedInAs, setSignedInAs] = useState<string | null>(null);

  const [roomCode, setRoomCode] = useState("");
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [round, setRound] = useState<Round | null>(null);
  const [guessText, setGuessText] = useState("");
  const [lastGuess, setLastGuess] = useState<string | null>(null);
  const [scores, setScores] = useState<Score[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  function accountFromForm(form: HTMLFormElement) {
    const data = new FormData(form);
    return {
      username: String(data.get("username") ?? ""),
      password: String(data.get("password") ?? ""),
      dateOfBirth: String(data.get("date_of_birth") ?? ""),
    };
  }

  function onRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = accountFromForm(event.currentTarget);
    void run("registered", async () => {
      await api("/users", {
        method: "POST",
        body: {
          username: fields.username,
          password: fields.password,
          ...(fields.dateOfBirth ? { date_of_birth: fields.dateOfBirth } : {}),
        },
      });
    });
  }

  function onLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = accountFromForm(event.currentTarget);
    void run("logged in", async () => {
      const body = await api<{ access_token: string }>("/login", {
        method: "POST",
        body: { username: fields.username, password: fields.password },
      });
      setToken(body.access_token);
      setSignedInAs(fields.username);
    });
  }

  function onLogout() {
    setToken(null);
    setSignedInAs(null);
    setLobby(null);
    setMembers([]);
    setRound(null);
    setScores([]);
    setLastGuess(null);
    setMessage("logged out");
  }

  function onHost() {
    void run("hosted lobby", async () => {
      const body = await api<Lobby>("/lobbies", {
        method: "POST",
        token,
      });
      setLobby(body);
      setRoomCode(body.room_code);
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
      const body = await api<{ lobby_id: number; status: string; current_round: number }>(
        `/lobbies/${lobby.lobby_id}/start`,
        { method: "POST", token },
      );
      setLobby({ ...lobby, status: body.status });
    });
  }

  function onRound() {
    if (!lobby) return;
    void run("round", async () => {
      setRound(
        await api<Round>(`/lobbies/${lobby.lobby_id}/round`, { token }),
      );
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
      setLobby({ ...lobby, status: body.status });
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

  return (
    <div className={styles.page}>
      <main className={styles.main}>
      <div className={styles.intro}>
      <h1>Guessing game</h1>
      <p>{signedInAs ? `signed in as ${signedInAs}` : "not signed in"}</p>
      {lobby ? (
        <p>
          lobby {lobby.lobby_id} code {lobby.room_code} status {lobby.status}
        </p>
      ) : (
        <p>no lobby</p>
      )}
      {message ? <p>{message}</p> : null}
      </div>

      <div className={styles.stack}>
      <form onSubmit={onLogin}>
        <fieldset disabled={busy}>
          <legend>Account</legend>
          <label>
            username
            <input
              name="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              required
            />
          </label>
          <label>
            password
            <input
              name="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              minLength={8}
              required
            />
          </label>
          <label>
            date of birth (optional)
            <input
              name="date_of_birth"
              type="date"
              value={dateOfBirth}
              onChange={(event) => setDateOfBirth(event.target.value)}
            />
          </label>
          <button type="button" onClick={(event) => {
            const form = event.currentTarget.form;
            if (form) onRegister({ preventDefault() {}, currentTarget: form } as FormEvent<HTMLFormElement>);
          }}>
            Register
          </button>
          <button type="submit">Log in</button>
          <button type="button" onClick={onLogout}>
            Log out
          </button>
        </fieldset>
      </form>

      <fieldset disabled={busy || !token}>
        <legend>Lobby</legend>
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

      <fieldset disabled={busy || !lobby}>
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

      <fieldset disabled={busy || !lobby}>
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
      </div>
      </main>
    </div>
  );
}
