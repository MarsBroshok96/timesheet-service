// ST-01: сессия — подписанная кука (HMAC-SHA256), httpOnly.
// Формат: base64url(payload) + "." + base64url(hmac).
// Payload: {uid, role, pw, exp} — роль вшита в подпись, middleware читает её
// без базы (403 на /admin/* до рендера); pw — штамп пароля: смена пароля
// делает все прежние сессии недействительными (приёмка, п.1).
// Секрет — SESSION_SECRET (обязателен в проде; в dev — фиксированный
// небезопасный секрет с предупреждением, чтобы сборка не падала молча).

import { createHmac, timingSafeEqual } from "node:crypto";
import { SESSION_COOKIE, type SessionPayload, type SessionRole } from "./session-types";

export { SESSION_COOKIE, type SessionPayload, type SessionRole };
const SESSION_TTL_SEC = 60 * 60 * 24 * 7; // неделя

const DEV_SECRET = "insecure-dev-secret-НЕ-ДЛЯ-ПРОДА";

const sessionSecret = (): string => {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length > 0) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET не задан (обязателен в production)");
  }
  return DEV_SECRET;
};

const b64url = (buf: Buffer): string => buf.toString("base64url");
const signData = (data: string): string =>
  b64url(createHmac("sha256", sessionSecret()).update(data).digest());

export const signSession = (
  userId: number,
  role: SessionRole = "EMPLOYEE",
  pw: string,
  now: Date = new Date(),
): string => {
  const payload: SessionPayload = {
    uid: userId,
    role,
    pw,
    exp: Math.floor(now.getTime() / 1000) + SESSION_TTL_SEC,
  };
  const data = b64url(Buffer.from(JSON.stringify(payload)));
  return `${data}.${signData(data)}`;
};

export const verifySession = (
  raw: string | undefined,
  now: Date = new Date(),
): SessionPayload | null => {
  if (!raw) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;
  const data = raw.slice(0, dot);
  const mac = raw.slice(dot + 1);
  const expected = signData(data);
  const macBuf = Buffer.from(mac);
  const expectedBuf = Buffer.from(expected);
  if (macBuf.length !== expectedBuf.length || !timingSafeEqual(macBuf, expectedBuf)) {
    return null;
  }
  return decodePayload(data, now);
};

export const decodePayload = (data: string, now: Date): SessionPayload | null => {
  try {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as SessionPayload;
    if (typeof payload.uid !== "number" || typeof payload.exp !== "number") return null;
    if (payload.role !== "SYSTEM_ADMIN" && payload.role !== "EMPLOYEE") return null;
    if (typeof payload.pw !== "string") return null; // сессии без штампа пароля недействительны
    if (payload.exp * 1000 <= now.getTime()) return null;
    return payload;
  } catch {
    return null;
  }
};

export const sessionCookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_TTL_SEC,
  // Secure только по явной настройке (https-контур): в http-запусках
  // браузер cookie с Secure не сохраняет и сессия теряется.
  secure: process.env.SESSION_COOKIE_SECURE === "true",
});