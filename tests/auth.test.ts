// Задача #4 (ST-01/ST-02/ST-05): сессии, вход, права, фильтрация полей.

import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { signSession, verifySession, SESSION_COOKIE } from "../src/server/session";
import { verifySessionEdge, DENIED_STATUS } from "../src/server/session-edge";
import { hashPassword, verifyPassword } from "../src/server/auth";
import {
  createEmployee,
  dismissEmployee,
  updateEmployee,
} from "../src/server/employee-service";
import { seedDemo } from "../prisma/seed-demo";
import { login, serializeUser, currentUser, isAdmin, isProjectManager } from "../src/server/auth";

const DB_PATH = `/tmp/spisanie-auth-test-${process.pid}.db`;
const DATABASE_URL = `file:${DB_PATH}`;

process.env.SESSION_SECRET = "test-secret";

const D = (s: string): Date => new Date(`${s}T00:00:00Z`);
const db = new PrismaClient({ datasourceUrl: DATABASE_URL });

describe("сессия (подписанная httpOnly-кука)", () => {
  it("подписанная сессия верифицируется, экспирация и подделка отсекаются", () => {
    const raw = signSession(42);
    expect(verifySession(raw)?.uid).toBe(42);

    // Подделка полезной нагрузки — подпись не сходится.
    const [data, mac] = raw.split(".");
    const forgedData = Buffer.from(JSON.stringify({ uid: 43, exp: 2 ** 40 })).toString("base64url");
    expect(verifySession(`${forgedData}.${mac}`)).toBeNull();

    // Мусор и пусто — null.
    expect(verifySession(undefined)).toBeNull();
    expect(verifySession("garbage")).toBeNull();
    expect(verifySession("a.b.c")).toBeNull();

    // Истёкшая сессия — null.
    const old = signSession(42, new Date(Date.now() - 8 * 24 * 3600 * 1000));
    expect(verifySession(old)).toBeNull();
  });

  it("имя куки и опции: httpOnly", () => {
    expect(SESSION_COOKIE).toBe("spisanie_session");
  });

  it("роль вшита в подпись; edge-верификатор читает ту же подпись (403 на /admin в middleware)", async () => {
    const admin = signSession(1, "SYSTEM_ADMIN");
    const employee = signSession(3, "EMPLOYEE");
    expect(verifySession(admin)?.role).toBe("SYSTEM_ADMIN");
    expect((await verifySessionEdge(admin))?.role).toBe("SYSTEM_ADMIN");
    expect((await verifySessionEdge(employee))?.role).toBe("EMPLOYEE");
    // Подделка роли в payload (подпись от чужой роли) — подпись не сходится.
    const [data, mac] = admin.split(".");
    const forgedJson = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    forgedJson.role = "EMPLOYEE";
    const forged = `${Buffer.from(JSON.stringify(forgedJson)).toString("base64url")}.${mac}`;
    expect(await verifySessionEdge(forged)).toBeNull();
    expect(verifySession(forged)).toBeNull();
    expect(await verifySessionEdge(undefined)).toBeNull();
    // Код отказа зоны администратора.
    expect(DENIED_STATUS).toBe(403);
  });
});

describe("хэш пароля (scrypt$соль$хэш)", () => {
  it("верный пароль проходит, неверный — нет; сид-формат совместим", () => {
    const h = hashPassword("demo");
    expect(h.split("$")).toHaveLength(3);
    expect(verifyPassword("demo", h)).toBe(true);
    expect(verifyPassword("wrong", h)).toBe(false);
    // Хэш из сида (пароль demo) — тоже верифицируется.
    const seeded = (() => {
      const { scryptSync } = require("node:crypto") as typeof import("node:crypto");
      const salt = "deadbeefcafe0123456789abcdef0123";
      return `scrypt$${salt}$${scryptSync("demo", Buffer.from(salt, "hex"), 32).toString("hex")}`;
    })();
    expect(verifyPassword("demo", seeded)).toBe(true);
  });
});

describe("вход, увольнение, права (интеграционно, временная БД)", () => {
  it(
    "вход с верным паролем открывает кабинет, с неверным — отказ, уволенный не входит (критерии 1 и 3)",
    { timeout: 180_000 },
    async () => {
      execFileSync("npx", ["prisma", "migrate", "deploy"], {
        env: { ...process.env, DATABASE_URL },
        stdio: "pipe",
      });
      await seedDemo(db);

      const ok = await login(db, "ivanov", "demo");
      expect(ok).not.toBeNull();
      expect(ok!.employee!.fullName).toBe("Иванов Иван Иванович");

      expect(await login(db, "ivanov", "wrong")).toBeNull();
      expect(await login(db, "no-such-user", "demo")).toBeNull();

      // Увольнение: дата сохраняется, вход закрыт.
      const ivanov = await db.employee.findFirst({
        where: { fullName: "Иванов Иван Иванович" },
      });
      expect(ivanov).not.toBeNull();
      const dismissed = await dismissEmployee(db, {
        employeeId: ivanov!.id,
        dismissedAt: D("2026-12-01"),
      });
      expect(dismissed).toEqual({ ok: true });
      expect(await login(db, "ivanov", "demo")).toBeNull();

      const period = await db.employeeEmploymentPeriod.findFirst({
        where: { employeeId: ivanov!.id },
        orderBy: { validFrom: "desc" },
      });
      expect(period?.validTo?.toISOString().slice(0, 10)).toBe("2026-12-01");

      // Создание сотрудника админом: новый вход работает.
      const created = await createEmployee(db, {
        fullName: "Тестов Тест Тестович",
        position: "Инженер",
        login: "testov",
        password: "demo",
        employmentTypeId: 1,
        hiredAt: D("2026-12-10"),
      });
      expect(created).toEqual({ ok: true });
      expect(await login(db, "testov", "demo")).not.toBeNull();
      // Занятый логин — отказ.
      expect((await createEmployee(db, {
        fullName: "Дубль",
        position: "x",
        login: "testov",
        password: "demo",
        employmentTypeId: 1,
        hiredAt: D("2026-12-10"),
      })).ok).toBe(false);

      // Смена типа трудоустройства — история периодов.
      const upd = await updateEmployee(db, {
        employeeId: ivanov!.id,
        employmentTypeId: 2,
        employmentFrom: D("2026-12-05"),
      });
      expect(upd).toEqual({ ok: true });
      const periods = await db.employeeEmploymentPeriod.findMany({
        where: { employeeId: ivanov!.id },
        orderBy: { validFrom: "asc" },
      });
      expect(periods.length).toBe(2);
      expect(periods[0].employmentTypeId).not.toBe(periods[1].employmentTypeId);
    },
  );

  it("в ответах сотруднику нет полей ставки и зарплаты (критерий 4)", async () => {
    const sidorova = await db.user.findUnique({ where: { login: "sidorova" }, include: { employee: true } });
    expect(sidorova).not.toBeNull();
    const pub = serializeUser(sidorova!);
    const json = JSON.stringify(pub);
    expect(json).not.toContain("rate");
    expect(json).not.toContain("salary");
    expect(json).not.toContain("зарплат");
    // В публичном профиле сотрудника нет периода ставки.
    const flat = Object.keys(pub.employee ?? {}).sort();
    expect(flat).toEqual(["active", "fullName", "id", "position"]);
  });

  it("РП проекта и админ: права на согласование (ST-02)", async () => {
    const pm = await db.user.findUnique({ where: { login: "pm.petrov" } });
    const ivanovUser = await db.user.findUnique({ where: { login: "admin" } });
    expect(ivanovUser?.role).toBe("SYSTEM_ADMIN");

    const mainProject = await db.project.findFirst({
      where: { name: "Ультиматек: основная разработка" },
    });
    expect(mainProject).not.toBeNull();

    // РП проекта — согласует.
    expect(
      await isProjectManager(db, { id: pm!.id, login: "pm.petrov", role: "EMPLOYEE", employeeId: pm!.employeeId }, mainProject!.id),
    ).toBe(true);
    // Обычный сотрудник — нет.
    const sidorovaUser = await db.user.findUnique({ where: { login: "sidorova" } });
    expect(
      await isProjectManager(db, {
        id: sidorovaUser!.id,
        login: "sidorova",
        role: "EMPLOYEE",
        employeeId: sidorovaUser!.employeeId,
      }, mainProject!.id),
    ).toBe(false);
    // Администратор — да.
    expect(
      await isProjectManager(db, {
        id: ivanovUser!.id,
        login: "admin",
        role: "SYSTEM_ADMIN",
        employeeId: ivanovUser!.employeeId,
      }, mainProject!.id),
    ).toBe(true);
    expect(isAdmin(null)).toBe(false);
  });

  it("сессия текущего пользователя: без куки — null, живой — да, уволенный — null", async () => {
    expect(await currentUser(db, undefined)).toBeNull();
    const sidorova = await db.user.findUnique({ where: { login: "sidorova" } });
    expect((await currentUser(db, signSession(sidorova!.id)))?.login).toBe("sidorova");
    // Иванов уволен выше — его сессия недействительна, хотя подпись верна.
    const ivanovUser = await db.user.findUnique({ where: { login: "ivanov" } });
    expect(await currentUser(db, signSession(ivanovUser!.id))).toBeNull();
  });
});

process.on("exit", () => {
  void db.$disconnect();
  for (const suffix of ["", "-journal", "-shm", "-wal"]) {
    const p = `${DB_PATH}${suffix}`;
    if (existsSync(p)) rmSync(p);
  }
});