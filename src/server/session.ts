// ST-01: сессия — подписанная кука (HMAC-SHA256), httpOnly.
// Формат: base64url(payload) + "." + base64url(hmac). Payload: {uid, exp}.
// Секрет — SESSION_SECRET (обязателен в проде; в dev — фиксированный
// небезопасный секрет с предупреждением, чтобы сборка не падала молча).

import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "spisanie_session";
const SESSION_TTL_SEC = 60 * 60 * 24 * 7; // неделя

export interface SessionPayload {
  uid: number;
  exp: number; // unix-секунды
}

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

export const signSession = (userId: number, now: Date = new Date()): string => {
  const payload: SessionPayload = {
    uid: userId,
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
  try {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as SessionPayload;
    if (typeof payload.uid !== "number" || typeof payload.exp !== "number") return null;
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
  secure: process.env.NODE_ENV === "production",
});