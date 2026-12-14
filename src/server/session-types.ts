// Общие типы сессии без node-зависимостей: импортируются и node-,
// и edge-реализацией (middleware).

export const SESSION_COOKIE = "spisanie_session";

export type SessionRole = "SYSTEM_ADMIN" | "EMPLOYEE";

export interface SessionPayload {
  uid: number;
  role: SessionRole;
  pw: string; // штамп пароля (8 символов хэша): смена пароля завершает сессии
  exp: number; // unix-секунды
}