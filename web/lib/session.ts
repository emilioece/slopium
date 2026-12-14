import type { Lobby } from "./types";

const TOKEN = "token";
const USERNAME = "username";
const LOBBY = "lobby";

export function loadSession(): {
  token: string | null;
  username: string | null;
  lobby: Lobby | null;
} {
  if (typeof window === "undefined") {
    return { token: null, username: null, lobby: null };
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
  return { token, username, lobby };
}

export function saveAuth(token: string, username: string): void {
  window.localStorage.setItem(TOKEN, token);
  window.localStorage.setItem(USERNAME, username);
}

export function saveLobby(lobby: Lobby): void {
  window.localStorage.setItem(LOBBY, JSON.stringify(lobby));
}

export function clearLobby(): void {
  window.localStorage.removeItem(LOBBY);
}

export function clearSession(): void {
  window.localStorage.removeItem(TOKEN);
  window.localStorage.removeItem(USERNAME);
  window.localStorage.removeItem(LOBBY);
}
