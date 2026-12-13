import Link from "next/link";
import styles from "./page.module.css";

type Props = {
  title: string;
  status?: string;
  message?: string | null;
  children: React.ReactNode;
};

export function Shell({ title, status, message, children }: Props) {
  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <nav className={styles.ctas}>
          <Link className={styles.secondary} href="/">
            Account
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
