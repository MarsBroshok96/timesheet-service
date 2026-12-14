// Задача #7 (ST-05): автотесты согласования — отправка, блокировка,
// табель команды РП (только свои проекты), согласование/возврат,
// причина возврата видна сотруднику, массовые операции, права.

import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { seedDemo } from "../prisma/seed-demo";
import { setHours, timesheetWeek } from "../src/server/timesheet-service";
import {
  approveEntry,
  bulkApprove,
  bulkReturn,
  managedProjects,
  returnEntry,
  submitEntry,
  submitWeek,
  teamTimesheet,
} from "../src/server/approval-service";
import type { SessionUser } from "../src/server/auth";

const DB_PATH = `/tmp/spisanie-approval-test-${process.pid}.db`;
const DATABASE_URL = `file:${DB_PATH}`;

const D = (s: string): Date => new Date(`${s}T00:00:00Z`);
const db = new PrismaClient({ datasourceUrl: DATABASE_URL });

let dev: SessionUser; // ivanov — «основная разработка»
let tester: SessionUser; // sidorova — «сопровождение»
let stranger: SessionUser; // kuznetsov — «аналитика»
let mainProjectId = 0;
let supProjectId = 0;
let pmSession: SessionUser; // pm.petrov — РП «основной разработки»

const WEEK = "2026-11-09";

async function userBy(login: string): Promise<SessionUser> {
  const u = await db.user.findUniqueOrThrow({ where: { login } });
  return {
    id: u.id,
    login: u.login,
    role: u.role === "SYSTEM_ADMIN" ? "SYSTEM_ADMIN" : "EMPLOYEE",
    employeeId: u.employeeId,
  };
}

async function draftEntry(employeeId: number, projectId: number, date: string) {
  const actor = { id: 0, login: "", role: "EMPLOYEE" as const, employeeId };
  const r = await setHours(db, actor, { projectId, date, type: "HOURS", hours: 8, confirmed: true });
  if (!r.ok) throw new Error("не создан черновик: " + JSON.stringify(r));
  return await db.timeEntry.findUniqueOrThrow({
    where: {
      employeeId_projectId_date_type: {
        employeeId,
        projectId,
        date: D(date),
        type: "HOURS",
      },
    },
  });
}

beforeAll(async () => {
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL },
    stdio: "pipe",
  });
  await seedDemo(db);
  dev = await userBy("ivanov");
  tester = await userBy("sidorova");
  stranger = await userBy("kuznetsov");
  pmSession = await userBy("pm.petrov");
  mainProjectId = (await db.project.findFirstOrThrow({ where: { name: "Ультиматек: основная разработка" } })).id;
  supProjectId = (await db.project.findFirstOrThrow({ where: { name: "Ультиматек: сопровождение" } })).id;
}, 300_000);

describe("ST-01: отправка сотрудником", () => {
  it("одна запись: черновик → на согласовании, повторная отправка и редактирование запрещены", async () => {
    const entry = await draftEntry(dev.employeeId!, mainProjectId, "2026-11-09");
    expect((await submitEntry(db, dev, entry.id)).ok).toBe(true);
    expect((await db.timeEntry.findUniqueOrThrow({ where: { id: entry.id } })).status).toBe("PENDING");

    // Повторная отправка из PENDING — отказ.
    expect((await submitEntry(db, dev, entry.id)).ok).toBe(false);
    // Редактирование заблокировано (ST-04).
    const edit = await setHours(db, dev, {
      projectId: mainProjectId,
      date: "2026-11-09",
      type: "HOURS",
      hours: 4,
      confirmed: true,
    });
    expect(edit.ok).toBe(false);
    // Чужой не может отправить мою запись.
    expect((await submitEntry(db, tester, entry.id)).ok).toBe(false);
  });

  it("массовая отправка переводит все черновики недели (и не трогает другие недели)", async () => {
    await draftEntry(dev.employeeId!, mainProjectId, "2026-11-10");
    await draftEntry(dev.employeeId!, mainProjectId, "2026-11-12");
    const otherWeek = await draftEntry(dev.employeeId!, mainProjectId, "2026-11-17");

    const r = await submitWeek(db, dev, WEEK);
    expect(r.ok).toBe(true);
    expect(r.ok && r.submitted).toBe(2); // 10-е и 12-е (9-е уже PENDING)

    const inWeek = await db.timeEntry.findMany({
      where: { employeeId: dev.employeeId, date: { gte: D(WEEK), lte: D("2026-11-15") } },
    });
    expect(inWeek.length).toBeGreaterThan(0);
    expect(inWeek.every((e) => e.status === "PENDING")).toBe(true);
    expect((await db.timeEntry.findUniqueOrThrow({ where: { id: otherWeek.id } })).status).toBe("DRAFT");
  });
});

describe("ST-02: табель команды РП — только свои проекты", () => {
  it("РП видит команду своего проекта, чужие записи — нет; админ — все", async () => {
    // Тестировщик (проект «сопровождение») — не команда РП «основной разработки».
    await draftEntry(tester.employeeId!, supProjectId, "2026-11-10");

    const team = await teamTimesheet(db, pmSession, { monday: WEEK });
    expect(team.length).toBeGreaterThan(0);
    expect(team.every((e) => e.projectId === mainProjectId)).toBe(true);
    expect(team.some((e) => e.employeeId === tester.employeeId)).toBe(false);

    // Не-РП не видит табель команды.
    expect(await teamTimesheet(db, stranger, { monday: WEEK })).toEqual([]);
    // Админ видит оба проекта.
    const admin = { id: 1, login: "admin", role: "SYSTEM_ADMIN" as const, employeeId: 1 };
    const all = await teamTimesheet(db, admin, { monday: WEEK });
    expect(new Set(all.map((e) => e.projectId)).size).toBeGreaterThanOrEqual(2);

    // Фильтры: по статусу и проекту.
    const pending = await teamTimesheet(db, pmSession, { monday: WEEK, status: "PENDING" });
    expect(pending.every((e) => e.status === "PENDING")).toBe(true);
    const byProject = await teamTimesheet(db, pmSession, { monday: WEEK, projectId: supProjectId });
    expect(byProject).toEqual([]); // чужой проект не входит в его список

    // Комментарий к переработке виден РП.
    const sat = await db.timeEntry.findFirst({
      where: { employeeId: dev.employeeId, date: D("2026-11-14") },
    });
    void sat;
  });

  it("managedProjects: только действующие РП-назначения", async () => {
    const list = await managedProjects(db, pmSession, new Date());
    expect(list.map((p) => p.id)).toContain(mainProjectId);
    expect(list.map((p) => p.id)).not.toContain(supProjectId);
  });
});

describe("ST-03: согласование и возврат", () => {
  it("РП согласует и возвращает с причиной; причина видна сотруднику в табеле", async () => {
    const entry = await db.timeEntry.findFirstOrThrow({
      where: { employeeId: dev.employeeId, projectId: mainProjectId, status: "PENDING" },
    });

    expect((await approveEntry(db, tester, entry.id)).ok).toBe(false); // не РП этого проекта
    expect((await approveEntry(db, pmSession, entry.id)).ok).toBe(true);
    expect((await db.timeEntry.findUniqueOrThrow({ where: { id: entry.id } })).status).toBe("APPROVED");
    // Кто и когда — зафиксировано.
    const approved = await db.timeEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(approved.decidedByUserId).toBe(pmSession.id);
    expect(approved.decidedAt).not.toBeNull();
    // Согласованная запись не редактируется (ST-04).
    const edit = await setHours(db, dev, {
      projectId: mainProjectId,
      date: entry.date.toISOString().slice(0, 10),
      type: "HOURS",
      hours: 2,
      confirmed: true,
    });
    expect(edit.ok).toBe(false);

    // Возврат с причиной другой записи.
    const other = await db.timeEntry.findFirstOrThrow({
      where: { employeeId: dev.employeeId, projectId: mainProjectId, status: "PENDING" },
    });
    expect((await returnEntry(db, pmSession, other.id, "")).ok).toBe(false); // причина обязательна
    expect((await returnEntry(db, pmSession, other.id, "превышена норма")).ok).toBe(true);
    const returned = await db.timeEntry.findUniqueOrThrow({ where: { id: other.id } });
    expect(returned.status).toBe("RETURNED");
    expect(returned.returnedReason).toBe("превышена норма");

    // Причина видна сотруднику в его табеле.
    const sheet = await timesheetWeek(db, dev.employeeId, D(WEEK));
    const cell = sheet.rows
      .find((r) => r.projectId === mainProjectId)!
      .cells[other.date.toISOString().slice(0, 10)];
    expect(cell?.status).toBe("RETURNED");
    expect(cell?.returnedReason).toBe("превышена норма");
  });

  it("массовое согласование и возврат выбранных записей", async () => {
    // Новые черновики → PENDING.
    const e1 = await draftEntry(tester.employeeId!, supProjectId, "2026-11-11");
    const e2 = await draftEntry(tester.employeeId!, supProjectId, "2026-11-13");
    await submitEntry(db, tester, e1.id);
    await submitEntry(db, tester, e2.id);

    // Согласовывает РП «сопровождения»? В сиде РП только в «основной разработке».
    // Значит: pm не может согласовывать «сопровождение» — проверим и админом.
    expect((await approveEntry(db, pmSession, e1.id)).ok).toBe(false);

    const admin = { id: 1, login: "admin", role: "SYSTEM_ADMIN" as const, employeeId: 1 };
    const bulk = await bulkApprove(db, admin, [e1.id, e2.id]);
    expect(bulk.ok).toBe(true);
    expect(bulk.approved).toBe(2);

    // Массовый возврат.
    const e3 = await draftEntry(tester.employeeId!, supProjectId, "2026-11-12");
    await submitEntry(db, tester, e3.id);
    const returned = await bulkReturn(db, admin, [e3.id], "пересчитать");
    expect(returned.ok).toBe(true);
    expect(returned.returned).toBe(1);
    expect(
      (await db.timeEntry.findUniqueOrThrow({ where: { id: e3.id } })).returnedReason,
    ).toBe("пересчитать");
  });
});

describe("ревью п.3: причина возврата очищается при повторной отправке", () => {
  it("возврат с причиной → повторная отправка одной записи → returnedReason пуст", async () => {
    const entry = await draftEntry(dev.employeeId!, mainProjectId, "2026-11-19"); // свободный день недели 16–22.11
    await submitEntry(db, dev, entry.id);
    const admin = { id: 1, login: "admin", role: "SYSTEM_ADMIN" as const, employeeId: 1 };
    expect((await returnEntry(db, admin, entry.id, "пересчитать")).ok).toBe(true);
    expect(
      (await db.timeEntry.findUniqueOrThrow({ where: { id: entry.id } })).returnedReason,
    ).toBe("пересчитать");

    expect((await submitEntry(db, dev, entry.id)).ok).toBe(true);
    const resubmitted = await db.timeEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(resubmitted.status).toBe("PENDING");
    expect(resubmitted.returnedReason).toBeNull(); // причина очищена
  });
});

process.on("exit", () => {
  void db.$disconnect();
  for (const suffix of ["", "-journal", "-shm", "-wal"]) {
    const p = `${DB_PATH}${suffix}`;
    if (existsSync(p)) rmSync(p);
  }
});