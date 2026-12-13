"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "../lib/api";
import { clearSession, loadSession, saveAuth } from "../lib/session";
import { Shell } from "./shell";

export default function Home() {
  const router = useRouter();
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
    });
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

  function onLogout() {
    clearSession();
    setSignedInAs(null);
    setMessage("logged out");
  }

  return (
    <Shell
      title="Guessing game"
      status={signedInAs ? `signed in as ${signedInAs}` : "not signed in"}
      message={message}
    >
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
          <button
            type="button"
            onClick={(event) => {
              const form = event.currentTarget.form;
              if (form) {
                onRegister({
                  preventDefault() {},
                  currentTarget: form,
                } as FormEvent<HTMLFormElement>);
              }
            }}
          >
            Register
          </button>
          <button type="submit">Log in</button>
          <button type="button" onClick={onLogout}>
            Log out
          </button>
        </fieldset>
      </form>
      {signedInAs ? <Link href="/lobby">Go to lobby</Link> : null}
    </Shell>
  );
}
