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
            slopium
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
