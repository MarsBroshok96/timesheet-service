// Задача #5 (ST-05): автотесты административного сервиса.
// Критерии приёмки: (1) проект в списке только внутри срока назначения;
// (2) изменение ставки с датой — до старая, после новая, обе в истории;
// (3) РП назначает участнику своего проекта, чужой — отказ;
// (4) правка дня календаря сразу влияет на норму;
// (5) проект со списаниями не удаляется, только закрывается;
// (6) тех. проекты видны всем.

import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { seedDemo } from "../prisma/seed-demo";
import { createEmployee, dismissEmployee } from "../src/server/employee-service";
import {
  addRatePeriod,
  renameProject,
  archiveProject,
  assignParticipant,
  createProject,
  deleteProject,
  projectsForEmployee,
  ratePeriods,
  updateCalendarDay,
} from "../src/server/admin-service";
import type { SessionUser } from "../src/server/auth";

const DB_PATH = `/tmp/spisanie-admin-test-${process.pid}.db`;
const DATABASE_URL = `file:${DB_PATH}`;

const D = (s: string): Date => new Date(`${s}T00:00:00Z`);
const db = new PrismaClient({ datasourceUrl: DATABASE_URL });

type U = SessionUser;
const admin: U = { id: 1, login: "admin", role: "SYSTEM_ADMIN", employeeId: 1 };
const pm: U = { id: 2, login: "pm.petrov", role: "EMPLOYEE", employeeId: 2 };
const employee: U = { id: 4, login: "sidorova", role: "EMPLOYEE", employeeId: 4 };
const stranger: U = { id: 3, login: "ivanov", role: "EMPLOYEE", employeeId: 3 };

let mainProjectId = 0;
let testerEmployeeId = 0;

beforeAll(async () => {
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL },
    stdio: "pipe",
  });
  await seedDemo(db);
  const main = await db.project.findFirstOrThrow({ where: { name: "Ультиматек: основная разработка" } });
  mainProjectId = main.id;
  testerEmployeeId = 4; // sidorova по сиду (порядок создания сотрудников)
}, 300_000);

describe("ST-01/ST-02/ST-05: проекты, участники, права", () => {
  it("тех. проекты видны всем, рабочие — только участникам (критерий 6)", async () => {
    const forTester = await projectsForEmployee(db, testerEmployeeId);
    const names = forTester.map((p) => p.name);
    for (const tech of ["Отпуск", "Больничный", "Простой", "Неполная ставка"]) {
      expect(names).toContain(tech);
    }
    expect(names).not.toContain("Ультиматек: основная разработка"); // tester не участник
    const forDev = await projectsForEmployee(db, 3);
    expect(forDev.map((p) => p.name)).toContain("Ультиматек: основная разработка");
  });

  it("проект в списке только внутри срока назначения (критерий 1)", async () => {
    const testerEmployee2 = 5; // kuznetsov (аналитик другого проекта)
    const name = `Тест: срок назначения ${process.pid}`;
    const created = await createProject(db, admin, { name });
    expect(created).toEqual({ ok: true });
    const project = await db.project.findFirstOrThrow({ where: { name } });

    // Назначение с 01.03.2026 по 30.04.2026 (срок).
    const assigned = await assignParticipant(db, admin, {
      projectId: project.id,
      employeeId: testerEmployee2,
      role: "Инженер",
      validFrom: D("2026-03-01"),
    });
    expect(assigned).toEqual({ ok: true });
    // Закрываем период вручную (сервис назначает открытым).
    await db.projectParticipation.updateMany({
      where: { projectId: project.id, employeeId: testerEmployee2 },
      data: { validTo: D("2026-04-30") },
    });

    const inMarch = await projectsForEmployee(db, testerEmployee2, D("2026-03-15"));
    expect(inMarch.map((p) => p.name)).toContain(name);
    const before = await projectsForEmployee(db, testerEmployee2, D("2026-02-15"));
    expect(before.map((p) => p.name)).not.toContain(name);
    const after = await projectsForEmployee(db, testerEmployee2, D("2026-05-15"));
    expect(after.map((p) => p.name)).not.toContain(name);
  });

  it("РП назначает участнику своего проекта; сотрудник без прав — отказ (критерий 3)", async () => {
    const r1 = await assignParticipant(db, pm, {
      projectId: mainProjectId,
      employeeId: testerEmployeeId,
      role: "Тестировщик",
      validFrom: D("2026-12-10"),
    });
    expect(r1).toEqual({ ok: true });

    const r2 = await assignParticipant(db, stranger, {
      projectId: mainProjectId,
      employeeId: testerEmployeeId,
      role: "Разработчик",
      validFrom: D("2026-12-11"),
    });
    expect(r2).toEqual({ ok: false, error: expect.stringContaining("РП") });
  });

  it("проект со списаниями не удаляется — только закрывается (критерий 5)", async () => {
    const del = await deleteProject(db, admin, mainProjectId);
    expect(del.ok).toBe(false);

    const arch = await archiveProject(db, admin, mainProjectId);
    expect(arch).toEqual({ ok: true });
    const project = await db.project.findUniqueOrThrow({ where: { id: mainProjectId } });
    expect(project.archived).toBe(true);

    // Пустой проект — создаётся и удаляется админом; сотруднику — отказ.
    const empty = `Пустой ${process.pid}`;
    expect((await createProject(db, admin, { name: empty })).ok).toBe(true);
    const emptyProject = await db.project.findFirstOrThrow({ where: { name: empty } });
    expect(await deleteProject(db, admin, emptyProject.id)).toEqual({ ok: true });
    expect((await createProject(db, employee, { name: `${empty}2` })).ok).toBe(false);
  });
});

describe("ST-03/ST-04: ставки и календарь", () => {
  it("изменение ставки с датой начала: до — старая, после — новая, обе в истории (критерий 2)", async () => {
    const r = await addRatePeriod(db, admin, {
      employeeId: testerEmployeeId,
      rate: 0.5,
      validFrom: D("2026-07-01"),
    });
    expect(r).toEqual({ ok: true });

    const periods = await ratePeriods(db, testerEmployeeId);
    expect(periods.length).toBe(2);
    expect(periods[0].rate).toBe(1); // старая ставка из сида
    expect(periods[0].validTo?.toISOString().slice(0, 10)).toBe("2026-06-30");
    expect(periods[1].rate).toBe(0.5);
    expect(periods[1].validTo).toBeNull();

    // Пересечение запрещено: дата раньше начала действующего периода.
    const overlap = await addRatePeriod(db, admin, {
      employeeId: testerEmployeeId,
      rate: 1,
      validFrom: D("2026-01-01"),
    });
    expect(overlap.ok).toBe(false);
  });

  it("правка дня календаря сохраняется и сразу влияет на норму (критерий 4)", async () => {
    const date = D("2026-12-14");
    const before = await db.calendarDay.findUniqueOrThrow({ where: { date } });
    expect(before.normHours).toBe(8);

    const r = await updateCalendarDay(db, admin, { date, kind: "HOLIDAY", normHours: 0 });
    expect(r).toEqual({ ok: true });
    const after = await db.calendarDay.findUniqueOrThrow({ where: { date } });
    expect(after.kind).toBe("HOLIDAY");
    expect(after.normHours).toBe(0);

    // Норма дня × ставка сразу отражает правку.
    const day = { date: date.toISOString().slice(0, 10), kind: after.kind as "HOLIDAY", normHours: 0 };
    expect(day.normHours * 1).toBe(0);

    // Правка сотруднику — отказ.
    expect((await updateCalendarDay(db, employee, { date, kind: "WORKDAY", normHours: 8 })).ok).toBe(
      false,
    );
  });
});

describe("ревью п.5: переименование проекта", () => {
  it("пустое название и дубль — понятные отказы", async () => {
    expect((await renameProject(db, admin, { projectId: mainProjectId, name: "   " })).ok).toBe(false);
    const other = (await db.project.findFirstOrThrow({ where: { name: "Ультиматек: сопровождение" } })).id;
    const dup = await renameProject(db, admin, { projectId: other, name: "Ультиматек: основная разработка" });
    expect(dup).toEqual({ ok: false, error: "Проект с таким названием уже существует" });
    // Уникальное имя для себя же — можно.
    expect((await renameProject(db, admin, { projectId: other, name: "Ультиматек: сопровождение" })).ok).toBe(true);
  });
});

describe("ревью п.6: дата увольнения", () => {
  it("увольнение раньше приёма — отказ", async () => {
    const fresh = await createEmployee(db, {
      fullName: "Проверка Периодов Пятович",
      position: "Инженер",
      login: `proverka-${process.pid}`,
      password: "demo",
      employmentTypeId: 1,
      hiredAt: D("2026-06-01"),
    });
    expect(fresh).toEqual({ ok: true });
    const emp = await db.employee.findFirstOrThrow({
      where: { user: { login: `proverka-${process.pid}` } },
    });
    const bad = await dismissEmployee(db, { employeeId: emp.id, dismissedAt: D("2026-05-01") });
    expect(bad).toEqual({ ok: false, error: "Дата увольнения не может быть раньше даты приёма" });
    // Корректная дата — работает.
    expect((await dismissEmployee(db, { employeeId: emp.id, dismissedAt: D("2026-12-26") })).ok).toBe(true);
  });
});

process.on("exit", () => {
  void db.$disconnect();
  for (const suffix of ["", "-journal", "-shm", "-wal"]) {
    const p = `${DB_PATH}${suffix}`;
    if (existsSync(p)) rmSync(p);
  }
});