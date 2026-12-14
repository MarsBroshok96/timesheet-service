// Проверка сессии в edge-runtime (middleware) через WebCrypto:
// HMAC-SHA256 совпадает с node-реализацией (src/server/session.ts).

import type { SessionPayload } from "./session-types";

const encoder = new TextEncoder();

// В edge-runtime нет Buffer — только Web-стандартные atob/btoa.
const b64urlToBytes = (s: string): Uint8Array => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(b64 + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

const bytesToB64url = (a: Uint8Array): string => {
  let bin = "";
  for (const b of a) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const importKey = async (secret: string): Promise<CryptoKey> => {
  if (!secret) throw new Error("SESSION_SECRET не задан");
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
};

const edgeSecret = (): string => {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length > 0) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET не задан (обязателен в production)");
  }
  return "insecure-dev-secret-НЕ-ДЛЯ-ПРОДА"; // тот же dev-секрет, что в session.ts
};

/** Проверка подписи и полезной нагрузки куки в edge-окружении. */
export const verifySessionEdge = async (
  raw: string | undefined,
  now: Date = new Date(),
): Promise<SessionPayload | null> => {
  if (!raw) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;
  const data = raw.slice(0, dot);
  const mac = raw.slice(dot + 1);

  const key = await importKey(edgeSecret());
  const expected = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  const macBuf = b64urlToBytes(mac);
  const expectedBuf = new Uint8Array(expected);
  if (macBuf.length !== expectedBuf.length) return null;
  let diff = 0;
  for (let i = 0; i < macBuf.length; i++) diff |= macBuf[i] ^ expectedBuf[i];
  if (diff !== 0) return null;

  try {
    const payload = JSON.parse(
      new TextDecoder().decode(b64urlToBytes(data)),
    ) as SessionPayload;
    if (typeof payload.uid !== "number" || typeof payload.exp !== "number") return null;
    if (payload.role !== "SYSTEM_ADMIN" && payload.role !== "EMPLOYEE") return null;
    if (typeof payload.pw !== "string") return null;
    if (payload.exp * 1000 <= now.getTime()) return null;
    return payload;
  } catch {
    return null;
  }
};

export const deniedResponseHtml = (): string =>
  `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>403</title></head>` +
  `<body style="font-family: sans-serif; text-align: center; padding: 64px;">` +
  `<h1 style="font-size: 72px; margin: 0;">403</h1>` +
  `<p style="font-size: 18px;">Доступ только администратору</p>` +
  `</body></html>`;

export const DENIED_STATUS = 403;