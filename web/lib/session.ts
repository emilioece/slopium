import { useSyncExternalStore } from "react";
import type { Lobby } from "./types";

const TOKEN = "token";
const USERNAME = "username";
const LOBBY = "lobby";

export type Session = {
  token: string | null;
  username: string | null;
  lobby: Lobby | null;
};

const EMPTY: Session = { token: null, username: null, lobby: null };
const listeners = new Set<() => void>();
let cacheKey = "";
let cacheValue: Session = EMPTY;

function sessionKey(): string {
  if (typeof window === "undefined") return "";
  return [
    window.localStorage.getItem(TOKEN),
    window.localStorage.getItem(USERNAME),
    window.localStorage.getItem(LOBBY),
  ].join("\0");
}

function notifySessionListeners(): void {
  cacheKey = "";
  for (const listener of listeners) listener();
}

function subscribe(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStoreChange);
  }
  return () => {
    listeners.delete(onStoreChange);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStoreChange);
    }
  };
}

export function loadSession(): Session {
  if (typeof window === "undefined") {
    return EMPTY;
  }
  const key = sessionKey();
  if (key === cacheKey) {
    return cacheValue;
  }
  const token = window.localStorage.getItem(TOKEN);
  const username = window.localStorage.getItem(USERNAME);
  const raw = window.localStorage.getItem(LOBBY);
  let lobby: Lobby | null = null;
  if (raw) {
    try {
      lobby = JSON.parse(raw) as Lobby;
    } catch {
      lobby = null;
    }
  }
  cacheKey = key;
  cacheValue = { token, username, lobby };
  return cacheValue;
}

/** Client session from localStorage without a mount effect (avoids set-state-in-effect). */
export function useSession(): Session {
  return useSyncExternalStore(subscribe, loadSession, () => EMPTY);
}

export function saveAuth(token: string, username: string): void {
  window.localStorage.setItem(TOKEN, token);
  window.localStorage.setItem(USERNAME, username);
  notifySessionListeners();
}

export function saveLobby(lobby: Lobby): void {
  window.localStorage.setItem(LOBBY, JSON.stringify(lobby));
  notifySessionListeners();
}

export function clearLobby(): void {
  window.localStorage.removeItem(LOBBY);
  notifySessionListeners();
}

export function clearSession(): void {
  window.localStorage.removeItem(TOKEN);
  window.localStorage.removeItem(USERNAME);
  window.localStorage.removeItem(LOBBY);
  notifySessionListeners();
}
