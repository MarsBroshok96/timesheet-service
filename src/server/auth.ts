// ST-01/ST-02: аутентификация (scrypt-хэш «scrypt$<salt>$<hash>»),
// вход с проверкой увольнения, права на сервере.
// Ставка и зарплата сотруднику не отдаются (фильтрация полей — serializeUser).

import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { verifySession } from "./session";

// ---------- Хэш пароля (совместим с сидом: scrypt$<salt-hex>$<hash-hex>) ----------

export const hashPassword = (password: string): string => {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
};

export const verifyPassword = (password: string, stored: string): boolean => {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  const actual = scryptSync(password, salt, expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
};

// ---------- Публичное представление (фильтрация полей) ----------

export interface PublicUser {
  id: number;
  login: string;
  role: "SYSTEM_ADMIN" | "EMPLOYEE";
  employee: {
    id: number;
    fullName: string;
    position: string;
    active: boolean;
    // НИКАКИХ полей ставки и зарплаты — они видны только администратору.
  } | null;
}

export const serializeUser = (user: {
  id: number;
  login: string;
  role: string;
  employee: { id: number; fullName: string; position: string; active: boolean } | null;
}): PublicUser => ({
  id: user.id,
  login: user.login,
  role: user.role === "SYSTEM_ADMIN" ? "SYSTEM_ADMIN" : "EMPLOYEE",
  employee: user.employee
    ? {
        id: user.employee.id,
        fullName: user.employee.fullName,
        position: user.employee.position,
        active: user.employee.active,
      }
    : null,
});

/**
 * Вход разрешён, пока период работы охватывает сегодня или ещё не наступил:
 * работает сейчас; принят в будущем (Д6); увольняется в будущем (п.4 —
 * active=false ставится сразу при увольнении, но вход жив до даты увольнения).
 * Не входит только тот, чей период уже закончился в прошлом.
 */
const employmentAllowsLogin = (
  periods: { validFrom: Date; validTo: Date | null }[],
  now: Date,
): boolean =>
  periods.some(
    (p) =>
      // период уже начался и ещё не закончился (дата увольнения в будущем — входит)
      (p.validFrom <= now && (p.validTo === null || now <= p.validTo)) ||
      // или период ещё не начался (принят в будущем — тоже входит)
      (p.validFrom > now && (p.validTo === null || now <= p.validTo)),
  );

// ---------- Вход (уволенный не входит; принятый в будущем и
// увольняющийся в будущем — входят, пока период работы охватывает сегодня) ----------

/** Штамп пароля для сессии: смена пароля делает прежние сессии недействительными. */
export const passwordStamp = (passwordHash: string): string =>
  passwordHash.split("$")[2]?.slice(0, 8) ?? "";

export const login = async (
  db: PrismaClient,
  loginName: string,
  password: string,
  now: Date = new Date(),
): Promise<PublicUser | null> => {
  const user = await db.user.findUnique({
    where: { login: loginName },
    include: {
      employee: {
        include: {
          employmentPeriods: true,
          ratePeriods: true,
          salaryPeriods: true,
        },
      },
    },
  });
  if (!user) return null;
  if (!verifyPassword(password, user.passwordHash)) return null;

  const emp = user.employee;
  // Правило входа по периодам работы (приёмка Д6 + п.4): входит тот, кто
  // работает сейчас, принят в будущем или увольняется в будущем.
  // Закрыт вход только тому, чей период уже закончился (уволен в прошлом).
  if (emp && !employmentAllowsLogin(emp.employmentPeriods, now)) return null;

  return serializeUser(user);
};

// ---------- Сессия и права (ST-02) ----------

export interface SessionUser {
  id: number;
  login: string;
  role: "SYSTEM_ADMIN" | "EMPLOYEE";
  employeeId: number | null;
}

export const sessionUserFrom = (rawCookie: string | undefined): SessionUser | null => {
  const payload = verifySession(rawCookie);
  if (!payload) return null;
  return { id: payload.uid, login: "", role: "EMPLOYEE", employeeId: null };
};

/** Пользователь сессии из БД (сессия валидна, пока запись существует и не уволена). */
export const currentUser = async (
  db: PrismaClient,
  rawCookie: string | undefined,
  now: Date = new Date(),
): Promise<SessionUser | null> => {
  const payload = verifySession(rawCookie);
  if (!payload) return null;
  const user = await db.user.findUnique({
    where: { id: payload.uid },
    include: { employee: { include: { employmentPeriods: true } } },
  });
  if (!user) return null;
  // Приёмка п.1: смена пароля завершает сессии — штамп в сессии должен
  // совпадать с текущим хэшем пароля.
  if (payload.pw !== passwordStamp(user.passwordHash)) return null;
  if (user.employee && !employmentAllowsLogin(user.employee.employmentPeriods, now)) {
    return null;
  }
  return {
    id: user.id,
    login: user.login,
    role: user.role === "SYSTEM_ADMIN" ? "SYSTEM_ADMIN" : "EMPLOYEE",
    employeeId: user.employeeId,
  };
};

export const isAdmin = (user: SessionUser | null): boolean =>
  user?.role === "SYSTEM_ADMIN";

/** РП проекта на дату: период участия с ролью «РП». */
export const isProjectManager = async (
  db: PrismaClient,
  user: SessionUser | null,
  projectId: number,
  on: Date = new Date(),
): Promise<boolean> => {
  if (!user) return false;
  if (isAdmin(user)) return true; // администратор согласует всё (решение 7)
  return db.projectParticipation
    .findMany({
      where: { employeeId: user.employeeId ?? -1, projectId },
    })
    .then((rows) =>
      rows.some(
        (p) =>
          p.roleInProject === "РП" && p.validFrom <= on && (p.validTo === null || on <= p.validTo),
      ),
    );
};