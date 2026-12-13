"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clearSession, loadSession } from "../lib/session";
import styles from "./page.module.css";

type Props = {
  title: string;
  status?: string;
  message?: string | null;
  children: React.ReactNode;
};

export function Shell({ title, status, message, children }: Props) {
  const router = useRouter();
  const [username, setUsername] = useState<string | null>(null);

  useEffect(() => {
    setUsername(loadSession().username);
  }, []);

  function onLogout() {
    clearSession();
    setUsername(null);
    router.push("/");
  }

  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <header className={styles.topBar}>
          <Link className={styles.brand} href="/">
            Slopium
          </Link>
          <div className={styles.topRight}>
            {username ? (
              <>
                <span>{username}</span>
                <button type="button" className={styles.topButton} onClick={onLogout}>
                  Log out
                </button>
              </>
            ) : null}
          </div>
        </header>
        <nav className={styles.ctas}>
          <Link className={styles.secondary} href="/">
            Home
          </Link>
          <Link className={styles.secondary} href="/lobby">
            Lobby
          </Link>
          <Link className={styles.secondary} href="/play">
            Play
          </Link>
        </nav>
        <div className={styles.intro}>
          <h1>{title}</h1>
          {status ? <p>{status}</p> : null}
          {message ? <p>{message}</p> : null}
        </div>
        <div className={styles.stack}>{children}</div>
      </main>
    </div>
  );
}
