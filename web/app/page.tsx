"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "../lib/api";
import { loadSession, saveAuth } from "../lib/session";
import { Shell } from "./shell";

type Mode = "choose" | "login" | "register";

export default function Home() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("choose");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [signedInAs, setSignedInAs] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSignedInAs(loadSession().username);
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

  function fields(form: HTMLFormElement) {
    const data = new FormData(form);
    return {
      username: String(data.get("username") ?? ""),
      password: String(data.get("password") ?? ""),
      dateOfBirth: String(data.get("date_of_birth") ?? ""),
    };
  }

  function onLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = fields(event.currentTarget);
    void run("logged in", async () => {
      const token = await api<{ access_token: string }>("/login", {
        method: "POST",
        body: { username: body.username, password: body.password },
      });
      saveAuth(token.access_token, body.username);
      setSignedInAs(body.username);
      router.push("/lobby");
    });
  }

  function onRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = fields(event.currentTarget);
    void run("registered", async () => {
      await api("/users", {
        method: "POST",
        body: {
          username: body.username,
          password: body.password,
          ...(body.dateOfBirth ? { date_of_birth: body.dateOfBirth } : {}),
        },
      });
      const token = await api<{ access_token: string }>("/login", {
        method: "POST",
        body: { username: body.username, password: body.password },
      });
      saveAuth(token.access_token, body.username);
      setSignedInAs(body.username);
      router.push("/lobby");
    });
  }

  if (signedInAs) {
    return (
      <Shell title="Slopium" status={`Welcome back, ${signedInAs}.`}>
        <p>
          <Link href="/lobby">Go to lobby</Link>
        </p>
      </Shell>
    );
  }

  if (mode === "choose") {
    return (
      <Shell title="Slopium" status="Room-code guessing with your friends." message={message}>
        <fieldset disabled={busy}>
          <legend>Get started</legend>
          <button type="button" onClick={() => setMode("login")}>
            Log in
          </button>
          <button type="button" onClick={() => setMode("register")}>
            First time? Register
          </button>
        </fieldset>
      </Shell>
    );
  }

  const isRegister = mode === "register";

  return (
    <Shell
      title="Slopium"
      status={isRegister ? "Create an account" : "Log in with your username"}
      message={message}
    >
      <form onSubmit={isRegister ? onRegister : onLogin}>
        <fieldset disabled={busy}>
          <legend>{isRegister ? "Register" : "Log in"}</legend>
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
              autoComplete={isRegister ? "new-password" : "current-password"}
              minLength={8}
              required
            />
          </label>
          {isRegister ? (
            <label>
              date of birth (optional)
              <input
                name="date_of_birth"
                type="date"
                value={dateOfBirth}
                onChange={(event) => setDateOfBirth(event.target.value)}
              />
            </label>
          ) : null}
          <button type="submit">{isRegister ? "Create account" : "Log in"}</button>
          <button type="button" onClick={() => setMode("choose")}>
            Back
          </button>
        </fieldset>
      </form>
    </Shell>
  );
}
