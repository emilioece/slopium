"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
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
  const pathname = usePathname();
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
            <svg className={styles.mark} viewBox="0 0 16 16" aria-hidden="true">
              <path
                fill="currentColor"
                d="M8 1.4c2.5 0 4.4 1.9 4.4 4.5 0 3.2-2.9 5.8-4.4 8.3C6.5 11.7 3.6 9.1 3.6 5.9 3.6 3.3 5.5 1.4 8 1.4Z"
              />
            </svg>
            Slopium
          </Link>
          <div className={styles.topRight}>
            {username ? (
              <>
                <span className={styles.who}>{username}</span>
                {pathname !== "/lobby" ? (
                  <Link className={styles.topLink} href="/lobby">
                    Lobby
                  </Link>
                ) : null}
                {pathname !== "/play" ? (
                  <Link className={styles.topLink} href="/play">
                    Play
                  </Link>
                ) : null}
                <button type="button" className={styles.topButton} onClick={onLogout}>
                  Log out
                </button>
              </>
            ) : null}
          </div>
        </header>
        <div className={styles.intro}>
          <h1>{title}</h1>
          {status ? <p>{status}</p> : null}
        </div>
        {message ? <p className={styles.note}>{message}</p> : null}
        <div className={styles.stack}>{children}</div>
      </main>
    </div>
  );
}
