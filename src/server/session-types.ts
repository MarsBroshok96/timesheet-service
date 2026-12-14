// Общие типы сессии без node-зависимостей: импортируются и node-,
// и edge-реализацией (middleware).

export const SESSION_COOKIE = "spisanie_session";

export type SessionRole = "SYSTEM_ADMIN" | "EMPLOYEE";

export interface SessionPayload {
  uid: number;
  role: SessionRole;
  exp: number; // unix-секунды
}