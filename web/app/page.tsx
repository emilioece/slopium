"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "../lib/api";
import { saveAuth, useSession } from "../lib/session";
import { Shell } from "./shell";
import styles from "./page.module.css";

type Mode = "choose" | "login" | "register";

export default function Home() {
  const router = useRouter();
  const session = useSession();
  const [mode, setMode] = useState<Mode>("choose");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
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
      router.push("/lobby");
    });
  }

  if (session.username) {
    return (
      <Shell title="welcome back." status={`signed in as ${session.username}.`}>
        <div className={styles.actions}>
          <Link className={styles.primary} href="/lobby">
            go to lobby
          </Link>
        </div>
      </Shell>
    );
  }

  if (mode === "choose") {
    return (
      <Shell
        title="one guess a round."
        status="room-code guessing with your friends. laaaaaarrrp."
        message={message}
      >
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            onClick={() => setMode("login")}
            disabled={busy}
          >
            log in
          </button>
          <button
            type="button"
            className={styles.quiet}
            onClick={() => setMode("register")}
            disabled={busy}
          >
            first time? register
          </button>
        </div>
      </Shell>
    );
  }

  const isRegister = mode === "register";

  return (
    <Shell
      title={isRegister ? "create an account" : "log in"}
      status={
        isRegister
          ? "a password is 8 characters or more."
          : "use the username you registered."
      }
      message={message}
    >
      <form className={styles.form} onSubmit={isRegister ? onRegister : onLogin}>
        <label className={styles.field}>
          <span className={styles.label}>username</span>
          <input
            className={styles.control}
            name="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            required
            disabled={busy}
          />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>password</span>
          <input
            className={styles.control}
            name="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={isRegister ? "new-password" : "current-password"}
            minLength={8}
            required
            disabled={busy}
          />
        </label>
        {isRegister ? (
          <label className={styles.field}>
            <span className={styles.label}>date of birth (optional)</span>
            <input
              className={styles.control}
              name="date_of_birth"
              type="date"
              value={dateOfBirth}
              onChange={(event) => setDateOfBirth(event.target.value)}
              disabled={busy}
            />
          </label>
        ) : null}
        <div className={styles.actions}>
          <button className={styles.primary} type="submit" disabled={busy}>
            {isRegister ? "create account" : "log in"}
          </button>
          <button
            className={styles.quiet}
            type="button"
            onClick={() => setMode("choose")}
            disabled={busy}
          >
            back
          </button>
        </div>
      </form>
    </Shell>
  );
}
