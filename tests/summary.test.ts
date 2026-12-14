// Задача #8 (ST-01…ST-05): сводная таблица РП — автотесты.
// Критерии: все члены команды перечислены; отклонения (меньше/больше нормы)
// посчитаны, норма — без отклонения; часы в выходной — переработка;
// разворот до проектов; смена недели меняет данные; не-РП — пусто.

import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { seedDemo } from "../prisma/seed-demo";
import { setHours } from "../src/server/timesheet-service";
import { submitEntry } from "../src/server/approval-service";
import { summaryWeek } from "../src/server/summary-service";
import type { SessionUser } from "../src/server/auth";

const DB_PATH = `/tmp/spisanie-summary-test-${process.pid}.db`;
const DATABASE_URL = `file:${DB_PATH}`;

const D = (s: string): Date => new Date(`${s}T00:00:00Z`);
const db = new PrismaClient({ datasourceUrl: DATABASE_URL });

const WEEK = "2026-11-09"; // 09–13 рабочие, 14–15 выходные

let pm: SessionUser;
let stranger: SessionUser;
let admin: SessionUser;
let mainProjectId = 0;
let supProjectId = 0;
let devEmployeeId = 0;

const mk = async (login: string): Promise<SessionUser> => {
  const u = await db.user.findUniqueOrThrow({ where: { login } });
  return {
    id: u.id,
    login: u.login,
    role: u.role === "SYSTEM_ADMIN" ? "SYSTEM_ADMIN" : "EMPLOYEE",
    employeeId: u.employeeId,
  };
};

const cell = (rows: Awaited<ReturnType<typeof run>>, employeeId: number, date: string) =>
  rows.find((r) => r.employeeId === employeeId)!.cells.find((c) => c.date === date)!;

const run = (actor: SessionUser, input: Parameters<typeof summaryWeek>[2]) =>
  summaryWeek(db, actor, input);

beforeAll(async () => {
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL },
    stdio: "pipe",
  });
  await seedDemo(db);
  pm = await mk("pm.petrov");
  stranger = await mk("kuznetsov");
  admin = await mk("admin");
  mainProjectId = (await db.project.findFirstOrThrow({ where: { name: "Ультиматек: основная разработка" } })).id;
  supProjectId = (await db.project.findFirstOrThrow({ where: { name: "Ультиматек: сопровождение" } })).id;
  devEmployeeId = (await db.user.findUniqueOrThrow({ where: { login: "ivanov" } })).employeeId!;

  const dev = await mk("ivanov");
  // Неделя 09–15: 09 по норме (8), 10 меньше (4, подтверждено), 11 больше (10),
  // 14 суббота — переработка 4 с комментарием.
  await setHours(db, dev, { projectId: mainProjectId, date: "2026-11-09", type: "HOURS", hours: 8 });
  await setHours(db, dev, { projectId: mainProjectId, date: "2026-11-10", type: "HOURS", hours: 4, confirmed: true });
  await setHours(db, dev, { projectId: mainProjectId, date: "2026-11-11", type: "HOURS", hours: 10, confirmed: true });
  await setHours(db, dev, {
    projectId: mainProjectId,
    date: "2026-11-14",
    type: "OVERTIME",
    hours: 4,
    comment: "смена",
  });
}, 300_000);

describe("ST-01/ST-02: команда, нормы и отклонения", () => {
  it("все члены команды РП перечислены (и только они)", async () => {
    const rows = await run(pm, { monday: WEEK });
    expect(rows.map((r) => r.employeeId)).toContain(devEmployeeId); // разработчик его проекта
    expect(rows.length).toBeGreaterThanOrEqual(1);
    // Тестировщик «сопровождения» — не команда РП «основной разработки».
    const testerId = (await db.user.findUniqueOrThrow({ where: { login: "sidorova" } })).employeeId;
    expect(rows.map((r) => r.employeeId)).not.toContain(testerId);
  });

  it("норма × ставка, отклонения: меньше/больше/норма; выходной — переработка", async () => {
    const rows = await run(pm, { monday: WEEK });
    const byNorm = cell(rows, devEmployeeId, "2026-11-09");
    expect(byNorm.norm).toBe(8); // 8 ч × ставка 1
    expect(byNorm.deviation).toBe("EQUAL");

    const less = cell(rows, devEmployeeId, "2026-11-10");
    expect(less.deviation).toBe("LESS");
    expect(less.norm).toBe(8);
    expect(less.actual).toBe(4);

    const more = cell(rows, devEmployeeId, "2026-11-11");
    expect(more.deviation).toBe("GREATER");
    expect(more.actual).toBe(10);

    // В выходной норма не считается, часы — переработка.
    const sat = cell(rows, devEmployeeId, "2026-11-14");
    expect(sat.overtime).toBe(true);
    expect(sat.actual).toBe(4);
    expect(sat.deviation).toBeNull();

    const sun = cell(rows, devEmployeeId, "2026-11-15");
    expect(sun.actual).toBe(0);
    expect(sun.overtime).toBe(false);

    // Сумма за неделю.
    const row = rows.find((r) => r.employeeId === devEmployeeId)!;
    expect(row.weekTotal).toBe(8 + 4 + 10 + 4);
  });
});

describe("ST-03: разворот строки — проекты и часы", () => {
  it("в проектах разворота — часы по дням и итог", async () => {
    const rows = await run(pm, { monday: WEEK });
    const row = rows.find((r) => r.employeeId === devEmployeeId)!;
    expect(row.projects.length).toBe(1); // только «основная разработка»
    const project = row.projects[0];
    expect(project.project).toBe("Ультиматек: основная разработка");
    expect(project.cells.find((c) => c.date === "2026-11-10")!.hours).toBe(4);
    expect(project.total).toBe(8 + 4 + 10 + 4);
  });
});

describe("ST-04: фильтры", () => {
  it("по проекту и по статусу (только согласованные)", async () => {
    // Согласуем одну запись.
    const dev = await mk("ivanov");
    const entry = await db.timeEntry.findFirstOrThrow({
      where: { employeeId: devEmployeeId, projectId: mainProjectId, date: D("2026-11-09") },
    });
    await submitEntry(db, dev, entry.id);
    await db.timeEntry.update({ where: { id: entry.id }, data: { status: "APPROVED" } });

    const approvedOnly = await run(pm, { monday: WEEK, statusFilter: "approved" });
    const row = approvedOnly.find((r) => r.employeeId === devEmployeeId)!;
    // Только согласованный день 09-го.
    expect(row.cells.find((c) => c.date === "2026-11-09")!.actual).toBe(8);
    expect(row.cells.find((c) => c.date === "2026-11-10")!.actual).toBe(0);

    // Фильтр по чужому проекту — пусто.
    expect(await run(pm, { monday: WEEK, projectId: supProjectId })).toEqual([]);
    // Фильтр по своему проекту — данные есть.
    const byProject = await run(pm, { monday: WEEK, projectId: mainProjectId });
    expect(byProject.length).toBeGreaterThan(0);
  });
});

describe("ST-05: права и недели", () => {
  it("не-РП получает пусто, админ — всех", async () => {
    expect(await run(stranger, { monday: WEEK })).toEqual([]);
    const all = await run(admin, { monday: WEEK });
    // Админ видит команду обоих проектов.
    expect(all.length).toBeGreaterThan(1);
  });

  it("переключение недели меняет данные", async () => {
    const thisWeek = await run(pm, { monday: WEEK });
    const otherWeek = await run(pm, { monday: "2026-11-16" });
    const rowThis = thisWeek.find((r) => r.employeeId === devEmployeeId)!;
    const rowOther = otherWeek.find((r) => r.employeeId === devEmployeeId)!;
    expect(rowThis.weekTotal).toBeGreaterThan(0);
    expect(rowOther.weekTotal).toBe(0); // той недели списаний нет
  });

  it("рабочий день без списаний (ноль часов) — отклонение «меньше нормы», не пусто", async () => {
    // Неделя 16–22.11: у дева записей нет. Ноль часов на рабочем дне —
    // LESS (меньше нормы), выходной — без отклонения.
    const otherWeek = await run(pm, { monday: "2026-11-16" });
    const row = otherWeek.find((r) => r.employeeId === devEmployeeId)!;
    const mon = row.cells.find((c) => c.date === "2026-11-16")!;
    expect(mon.actual).toBe(0);
    expect(mon.norm).toBe(8);
    expect(mon.deviation).toBe("LESS"); // ноль — тоже меньше нормы
    const sat = row.cells.find((c) => c.date === "2026-11-21")!;
    expect(sat.deviation).toBeNull(); // выходной — без отклонения
    expect(sat.overtime).toBe(false);
  });
});

process.on("exit", () => {
  void db.$disconnect();
  for (const suffix of ["", "-journal", "-shm", "-wal"]) {
    const p = `${DB_PATH}${suffix}`;
    if (existsSync(p)) rmSync(p);
  }
});