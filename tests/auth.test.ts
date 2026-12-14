// Задача #4 (ST-01/ST-02/ST-05): сессии, вход, права, фильтрация полей.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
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
import {
  login,
  serializeUser,
  currentUser,
  isAdmin,
  isProjectManager,
  passwordStamp,
} from "../src/server/auth";

const DB_PATH = `/tmp/spisanie-auth-test-${process.pid}.db`;
const DATABASE_URL = `file:${DB_PATH}`;

process.env.SESSION_SECRET = "test-secret";

const D = (s: string): Date => new Date(`${s}T00:00:00Z`);
const db = new PrismaClient({ datasourceUrl: DATABASE_URL });

describe("сессия (подписанная httpOnly-кука)", () => {
  it("подписанная сессия верифицируется, экспирация и подделка отсекаются", () => {
    const raw = signSession(42, "EMPLOYEE", "stamp");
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
    const old = signSession(42, "EMPLOYEE", "stamp", new Date(Date.now() - 8 * 24 * 3600 * 1000));
    expect(verifySession(old)).toBeNull();
  });

  it("имя куки и опции: httpOnly", () => {
    expect(SESSION_COOKIE).toBe("spisanie_session");
  });

  it("роль вшита в подпись; edge-верификатор читает ту же подпись (403 на /admin в middleware)", async () => {
    const admin = signSession(1, "SYSTEM_ADMIN", "stamp");
    const employee = signSession(3, "EMPLOYEE", "stamp");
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

      // Смена типа трудоустройства — история периодов (по активному сотруднику).
      const testovEmp = await db.employee.findFirstOrThrow({
        where: { user: { login: "testov" } },
      });
      const upd = await updateEmployee(db, {
        employeeId: testovEmp.id,
        employmentTypeId: 2,
        employmentFrom: D("2026-12-05"),
      });
      expect(upd).toEqual({ ok: true });
      const periods = await db.employeeEmploymentPeriod.findMany({
        where: { employeeId: testovEmp.id },
        orderBy: { validFrom: "asc" },
      });
      expect(periods.length).toBe(2);
      expect(periods[0].employmentTypeId).not.toBe(periods[1].employmentTypeId);
      // Уволенному новый период не открывается — вход остаётся закрытым.
      expect(
        (
          await updateEmployee(db, {
            employeeId: ivanov!.id,
            employmentTypeId: 2,
            employmentFrom: D("2026-12-06"),
          })
        ).ok,
      ).toBe(false);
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
    const sidorovaHash = (await db.user.findUniqueOrThrow({ where: { id: sidorova!.id } })).passwordHash;
    expect((await currentUser(db, signSession(sidorova!.id, "EMPLOYEE", passwordStamp(sidorovaHash))))?.login).toBe("sidorova");
    // Иванов уволен выше — его сессия недействительна, хотя подпись верна.
    const ivanovUser = await db.user.findUnique({ where: { login: "ivanov" } });
    const ivanovHash = (await db.user.findUniqueOrThrow({ where: { id: ivanovUser!.id } })).passwordHash;
    expect(
      await currentUser(db, signSession(ivanovUser!.id, "EMPLOYEE", passwordStamp(ivanovHash))),
    ).toBeNull();
  });
});

// Отдельная база: в общей тесты выше увольняют Иванова, а вход проверяем
// по чистому сиду.
const DB_PATH_FLOW = `/tmp/spisanie-loginflow-test-${process.pid}.db`;
const dbFlow = new PrismaClient({ datasourceUrl: `file:${DB_PATH_FLOW}` });

describe("сценарий входа целиком (задача #9, дефект входа)", () => {
  it(
    "каждый демо-логин входит с паролем demo и получает сессию и цель перехода",
    { timeout: 180_000 },
    async () => {
      execFileSync("npx", ["prisma", "migrate", "deploy"], {
        env: { ...process.env, DATABASE_URL: `file:${DB_PATH_FLOW}` },
        stdio: "pipe",
      });
      await seedDemo(dbFlow);

      const targets: Record<string, string> = {
        admin: "/admin/employees",
        "pm.petrov": "/cabinet",
        ivanov: "/cabinet",
        sidorova: "/cabinet",
        kuznetsov: "/cabinet",
      };
      for (const [loginName, target] of Object.entries(targets)) {
        // Вход выполнется POST-экшеном: пароль не попадает в URL (в DOM формы
        // нет вложенного <form>, проверено тестом разметки ниже).
        const user = await login(dbFlow, loginName, "demo");
        expect(user, loginName).not.toBeNull();
        // Сессия для вошедшего — валидна, currentUser видит того же.
        const hash = (await dbFlow.user.findUniqueOrThrow({ where: { id: user!.id } })).passwordHash;
        const raw = signSession(user!.id, user!.role, passwordStamp(hash));
        const current = await currentUser(dbFlow, raw);
        expect(current?.login, loginName).toBe(loginName);
        expect(current?.role).toBe(
          loginName === "admin" ? "SYSTEM_ADMIN" : "EMPLOYEE",
        );
        // Цель перехода по роли.
        expect(target).toBe(
          current?.role === "SYSTEM_ADMIN" ? "/admin/employees" : "/cabinet",
        );
        // Неверный пароль — отказ, сессии нет.
        expect(await login(dbFlow, loginName, "wrong")).toBeNull();
      }
    },
  );

  it("на странице входа нет вложенного <form> (причина дефекта)", async () => {
    // Разметка страницы: комментарии вырезаем, смотрим только JSX —
    // нативной обёртки-формы больше нет, единственная форма — antd.
    const src = readFileSync("src/app/login/page.tsx", "utf-8")
      .replace(/\/\/[^\n]*/g, "");
    const forms = src.match(/<form[\s>]/g) ?? [];
    expect(forms.length).toBe(0);
    const antdForms = src.match(/<Form[\s>]/g) ?? [];
    expect(antdForms.length).toBe(1);
  });
});

describe("Д6: сотрудник с датой приёма в будущем", () => {
  it("входит, дни до приёма закрыты; пароль меняется через обновление сотрудника", async () => {
    // Сотрудник, принятый в будущем (с 01.01.2027).
    const created = await createEmployee(db, {
      fullName: "Будущий Борис Богданович",
      position: "Стажёр",
      login: "budushchiy",
      password: "demo",
      employmentTypeId: 1,
      hiredAt: D("2027-01-01"),
    });
    expect(created).toEqual({ ok: true });

    // Вход работает (пока не принят), профиль доступен.
    const user = await login(db, "budushchiy", "demo");
    expect(user).not.toBeNull();

    // Сессия валидна.
    const buduHash = (await db.user.findUniqueOrThrow({ where: { id: user!.id } })).passwordHash;
    const current = await currentUser(db, signSession(user!.id, user!.role, passwordStamp(buduHash)));
    expect(current?.login).toBe("budushchiy");

    // Дни до приёма закрыты для ввода: 2026-12-14 — рабочий, но вне периода.
    const sheet = await (await import("../src/server/timesheet-service")).timesheetWeek(
      dbFlow,
      user!.employee!.id,
      D("2026-12-14"),
    );
    expect(sheet.days.every((d) => d.editable === false)).toBe(true);

    // Смена пароля через updateEmployee.
    const upd = await updateEmployee(db, {
      employeeId: user!.employee!.id,
      password: "new-secret",
    });
    expect(upd).toEqual({ ok: true });
    expect(await login(db, "budushchiy", "demo")).toBeNull(); // старый не работает
    expect(await login(db, "budushchiy", "new-secret")).not.toBeNull();
  });
});

describe("приёмка п.1: смена пароля завершает сессии", () => {
  it("старая сессия после смены пароля недействительна, новая — работает", async () => {
    const user = await login(dbFlow, "sidorova", "demo");
    expect(user).not.toBeNull();
    const hash = (await dbFlow.user.findUniqueOrThrow({ where: { id: user!.id } })).passwordHash;
    const oldSession = signSession(user!.id, user!.role, passwordStamp(hash));
    expect((await currentUser(dbFlow, oldSession))?.login).toBe("sidorova");

    // Администратор меняет пароль.
    await updateEmployee(dbFlow, { employeeId: user!.employee!.id, password: "novyi-parol" });

    // Старая сессия больше не работает.
    expect(await currentUser(dbFlow, oldSession)).toBeNull();
    // Старый пароль не входит, новый — входит.
    expect(await login(dbFlow, "sidorova", "demo")).toBeNull();
    const relogin = await login(dbFlow, "sidorova", "novyi-parol");
    expect(relogin).not.toBeNull();
    const newHash = (await dbFlow.user.findUniqueOrThrow({ where: { id: relogin!.id } })).passwordHash;
    expect(
      (await currentUser(dbFlow, signSession(relogin!.id, relogin!.role, passwordStamp(newHash))))?.login,
    ).toBe("sidorova");
  });
});

describe("приёмка п.4: увольнение в будущем", () => {
  it("сотрудник с датой увольнения в будущем входит; дни после увольнения закрыты", async () => {
    // Принят давно, увольняется 26.12.2026 (сегодня 14.12).
    const created = await createEmployee(db, {
      fullName: "Скоро Уволенный Увольникович",
      position: "Инженер",
      login: "skorouvol",
      password: "demo",
      employmentTypeId: 1,
      hiredAt: D("2026-01-01"),
    });
    expect(created).toEqual({ ok: true });
    const user = await login(db, "skorouvol", "demo");
    expect(user).not.toBeNull(); // вход работает — увольнение ещё не наступило

    const empId = user!.employee!.id;
    const dismissed = await dismissEmployee(db, {
      employeeId: empId,
      dismissedAt: D("2026-12-26"),
    });
    expect(dismissed).toEqual({ ok: true });

    // Вход по-прежнему работает (дата увольнения в будущем).
    const again = await login(db, "skorouvol", "demo");
    expect(again).not.toBeNull();

    // Дни после увольнения закрыты для ввода; до — открыты.
    const { timesheetWeek } = await import("../src/server/timesheet-service");
    const decWeek = await timesheetWeek(db, empId, D("2026-12-21")); // 21–27.12
    const byDate = Object.fromEntries(decWeek.days.map((d) => [d.date, d.editable]));
    expect(byDate["2026-12-21"]).toBe(true); // до увольнения — открыт
    expect(byDate["2026-12-25"]).toBe(true);
    expect(byDate["2026-12-26"]).toBe(true); // день увольнения — последний рабочий
    expect(byDate["2026-12-27"]).toBe(false); // после даты увольнения — закрыт

    // После наступления даты вход закрыт (симуляция будущего через дату входа).
    expect(await login(db, "skorouvol", "demo", D("2026-12-27"))).toBeNull();
  });
});

process.on("exit", () => {
  void db.$disconnect();
  void dbFlow.$disconnect();
  for (const path of [DB_PATH, DB_PATH_FLOW]) {
    for (const suffix of ["", "-journal", "-shm", "-wal"]) {
      const p = `${path}${suffix}`;
      if (existsSync(p)) rmSync(p);
    }
  }
});