// Задача #6 (ST-01…ST-06): табель недели — автотесты сервиса.
// Критерии из US-30-3: только свои и тех. проекты; дни помечены; суммы;
// массовый ввод — только рабочие дни; расхождение — подтверждение;
// выходной без комментария не сохраняется, с комментарием — переработка;
// вне периода работы — блокировка; блокировка PENDING/APPROVED.

import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { seedDemo } from "../prisma/seed-demo";
import {
  bulkFill,
  mondayOf,
  setHours,
  timesheetWeek,
} from "../src/server/timesheet-service";
import type { SessionUser } from "../src/server/auth";

const DB_PATH = `/tmp/spisanie-sheet-test-${process.pid}.db`;
const DATABASE_URL = `file:${DB_PATH}`;

const D = (s: string): Date => new Date(`${s}T00:00:00Z`);
const db = new PrismaClient({ datasourceUrl: DATABASE_URL });

let dev: SessionUser; // ivanov — разработчик «Ультиматек: основная разработка»
let tester: SessionUser; // sidorova — тестировщик «сопровождение»
let stranger: SessionUser; // kuznetsov — аналитик «аналитика»
let mainProjectId = 0;
let supProjectId = 0;
let techProjectId = 0;

beforeAll(async () => {
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL },
    stdio: "pipe",
  });
  await seedDemo(db);
  const findUser = async (login: string): Promise<SessionUser> => {
    const u = await db.user.findUniqueOrThrow({ where: { login } });
    return { id: u.id, login: u.login, role: u.role === "SYSTEM_ADMIN" ? "SYSTEM_ADMIN" : "EMPLOYEE", employeeId: u.employeeId };
  };
  dev = await findUser("ivanov");
  tester = await findUser("sidorova");
  stranger = await findUser("kuznetsov");
  mainProjectId = (await db.project.findFirstOrThrow({ where: { name: "Ультиматек: основная разработка" } })).id;
  supProjectId = (await db.project.findFirstOrThrow({ where: { name: "Ультиматек: сопровождение" } })).id;
  techProjectId = (await db.project.findFirstOrThrow({ where: { name: "Отпуск" } })).id;
}, 300_000);

// Неделя 09–15.11.2026: 09–13 рабочие (13-е пятница), 14–15 выходные.
const WEEK = "2026-11-09";

describe("ST-01: табель недели — видимость и разметка", () => {
  it("видны только свои проекты и все тех., чужой рабочий — нет", async () => {
    const sheet = await timesheetWeek(db, dev.employeeId, D(WEEK));
    const names = sheet.rows.map((r) => r.name);
    expect(names).toContain("Ультиматек: основная разработка");
    for (const tech of ["Отпуск", "Больничный", "Простой", "Неполная ставка"]) {
      expect(names).toContain(tech);
    }
    expect(names).not.toContain("Ультиматек: сопровождение"); // чужой
    expect(names).not.toContain("Ультиматек: аналитика");
  });

  it("дни помечены: рабочие активные, выходные — нет, сокращённый выделен", async () => {
    const sheet = await timesheetWeek(db, dev.employeeId, D(WEEK));
    const byDate = Object.fromEntries(sheet.days.map((d) => [d.date, d]));
    expect(byDate["2026-11-09"].active).toBe(true); // понедельник
    expect(byDate["2026-11-14"].active).toBe(false); // суббота
    expect(byDate["2026-11-15"].active).toBe(false); // воскресенье
    // 03.11.2026 — сокращённый предпраздничный (данные isdayoff.ru).
    const short = await timesheetWeek(db, dev.employeeId, D("2026-11-02"));
    expect(short.days.find((d) => d.date === "2026-11-03")?.shortened).toBe(true);
  });
});

describe("ST-02: ввод часов и суммы", () => {
  it("часы сохраняются и попадают в суммы за день и за неделю", async () => {
    const r = await setHours(db, dev, {
      projectId: mainProjectId,
      date: "2026-11-09",
      type: "HOURS",
      hours: 8,
    });
    expect(r.ok).toBe(true);

    const sheet = await timesheetWeek(db, dev.employeeId, D(WEEK));
    expect(sheet.dayTotals["2026-11-09"]).toBe(8);
    expect(sheet.weekGrandTotal).toBe(8);
    const row = sheet.rows.find((x) => x.projectId === mainProjectId)!;
    expect(row.cells["2026-11-09"]?.hours).toBe(8);
    expect(row.weekTotal).toBe(8);
  });
});

describe("ST-03: массовый ввод — только рабочие дни", () => {
  it("заполняет рабочие дни недели, выходные не трогает", async () => {
    const r = await bulkFill(db, dev, { projectId: mainProjectId, monday: WEEK, hours: 8 });
    expect(r.ok).toBe(true);
    expect(r.ok && r.data?.filled).toBe(5); // 09–13

    const sheet = await timesheetWeek(db, dev.employeeId, D(WEEK));
    for (const d of ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"]) {
      const cell = sheet.rows.find((x) => x.projectId === mainProjectId)!.cells[d];
      expect(cell?.hours).toBe(8);
    }
    const sat = sheet.rows.find((x) => x.projectId === mainProjectId)!.cells["2026-11-14"];
    expect(sat).toBeNull();
    expect(sheet.weekGrandTotal).toBe(5 * 8);
  });
});

describe("ST-04: предупреждение при расхождении", () => {
  // Понедельник 09.11 заполнен ST-02/ST-03 — берём чистую неделю 16–22.11.
  const DAY = "2026-11-17"; // вторник, рабочий
  const WEEK2 = "2026-11-16";

  it("ввод не по норме — подтверждение; подтвердил — сохранилось, отменил — нет", async () => {
    const ask = await setHours(db, dev, {
      projectId: mainProjectId,
      date: DAY,
      type: "HOURS",
      hours: 4,
    });
    expect(ask.ok).toBe(false);
    expect(!ask.ok && ask.kind === "CONFIRM" && ask.expectedHours).toBe(8);

    // Без подтверждения записи нет.
    expect(
      await db.timeEntry.findUnique({
        where: {
          employeeId_projectId_date_type: {
            employeeId: dev.employeeId!,
            projectId: mainProjectId,
            date: D(DAY),
            type: "HOURS",
          },
        },
      }),
    ).toBeNull();

    const ok = await setHours(db, dev, {
      projectId: mainProjectId,
      date: DAY,
      type: "HOURS",
      hours: 4,
      confirmed: true,
    });
    expect(ok.ok).toBe(true);
    const sheet = await timesheetWeek(db, dev.employeeId, D(WEEK2));
    expect(sheet.rows.find((x) => x.projectId === mainProjectId)!.cells[DAY]?.hours).toBe(4);
    expect(sheet.dayTotals[DAY]).toBe(4);
  });
});

describe("ST-05: переработка в выходной", () => {
  it("без комментария не сохраняется, с комментарием — сохраняется как переработка", async () => {
    const noComment = await setHours(db, dev, {
      projectId: mainProjectId,
      date: "2026-11-14", // суббота
      type: "OVERTIME",
      hours: 4,
    });
    expect(noComment.ok).toBe(false);

    const withComment = await setHours(db, dev, {
      projectId: mainProjectId,
      date: "2026-11-14",
      type: "OVERTIME",
      hours: 4,
      comment: "устранение сбоя",
    });
    expect(withComment.ok).toBe(true);
    const sheet = await timesheetWeek(db, dev.employeeId, D(WEEK));
    const cell = sheet.rows.find((x) => x.projectId === mainProjectId)!.cells["2026-11-14"];
    expect(cell?.type).toBe("OVERTIME");
    expect(cell?.hours).toBe(4);
    expect(cell?.comment).toBe("устранение сбоя");
  });

  it("часы (не переработка) в выходной отклоняются; переработка в рабочий — тоже", async () => {
    const hoursOnSat = await setHours(db, dev, {
      projectId: mainProjectId,
      date: "2026-11-15",
      type: "HOURS",
      hours: 8,
    });
    expect(hoursOnSat.ok).toBe(false);
    const overtimeOnWorkday = await setHours(db, dev, {
      projectId: mainProjectId,
      date: "2026-11-11",
      type: "OVERTIME",
      hours: 4,
      comment: "смена",
    });
    expect(overtimeOnWorkday.ok).toBe(false);
  });

  it("переработка в тех. проект не фиксируется", async () => {
    const r = await setHours(db, dev, {
      projectId: techProjectId,
      date: "2026-11-14",
      type: "OVERTIME",
      hours: 4,
      comment: "причина",
    });
    expect(r.ok).toBe(false);
    // Часы в тех. проект — можно.
    const ok = await setHours(db, dev, {
      projectId: techProjectId,
      date: "2026-11-12",
      type: "HOURS",
      hours: 8,
    });
    expect(ok.ok).toBe(true);
  });
});

describe("ST-06: блокировки", () => {
  it("дни вне периода работы недоступны, чужой проект — отказ", async () => {
    // Период работы сотрудника — с 01.01.2026 (сид): неделя ДО приёма закрыта.
    const tooEarly = await setHours(db, dev, {
      projectId: mainProjectId,
      date: "2025-12-31",
      type: "HOURS",
      hours: 8,
    });
    expect(tooEarly.ok).toBe(false);

    const sheet = await timesheetWeek(db, dev.employeeId, D("2025-12-22")); // неделя целиком до приёма
    expect(sheet.days.every((d) => d.editable === false)).toBe(true);

    // Чужой проект напрямую.
    const alien = await setHours(db, dev, {
      projectId: supProjectId,
      date: "2026-11-09",
      type: "HOURS",
      hours: 8,
    });
    expect(alien.ok).toBe(false);
  });

  it("записи на согласовании и согласованные не редактируются", async () => {
    const entry = await db.timeEntry.findFirstOrThrow({
      where: { employeeId: dev.employeeId, projectId: mainProjectId, date: D("2026-11-09") },
    });
    await db.timeEntry.update({ where: { id: entry.id }, data: { status: "PENDING" } });
    const r = await setHours(db, dev, {
      projectId: mainProjectId,
      date: "2026-11-09",
      type: "HOURS",
      hours: 4,
      confirmed: true,
    });
    expect(r.ok).toBe(false);

    await db.timeEntry.update({ where: { id: entry.id }, data: { status: "APPROVED" } });
    const r2 = await setHours(db, dev, {
      projectId: mainProjectId,
      date: "2026-11-09",
      type: "HOURS",
      hours: 4,
      confirmed: true,
    });
    expect(r2.ok).toBe(false);
  });

  it("монdayOf считает понедельник недели", () => {
    expect(mondayOf(D("2026-11-12")).toISOString().slice(0, 10)).toBe("2026-11-09");
    expect(mondayOf(D("2026-11-09")).toISOString().slice(0, 10)).toBe("2026-11-09");
    expect(mondayOf(D("2026-11-15")).toISOString().slice(0, 10)).toBe("2026-11-09");
  });

  it("тестировщик видит только свой проект из сотрудников (независимость данных)", async () => {
    const sheet = await timesheetWeek(db, tester.employeeId, D(WEEK));
    expect(sheet.rows.map((r) => r.name)).not.toContain("Ультиматек: основная разработка");
    expect(sheet.rows.map((r) => r.name)).toContain("Ультиматек: сопровождение");
    void stranger;
  });
});

process.on("exit", () => {
  void db.$disconnect();
  for (const suffix of ["", "-journal", "-shm", "-wal"]) {
    const p = `${DB_PATH}${suffix}`;
    if (existsSync(p)) rmSync(p);
  }
});
// Ревью, BLOCK: ввод часов после смены роли (два периода участия).
describe("ревью BLOCK: период участия, покрывающий дату", () => {
  const admin = (): SessionUser => ({
    id: 1,
    login: "admin",
    role: "SYSTEM_ADMIN",
    employeeId: 1,
  });

  it("после смены роли ввод часов по дате после смены работает", async () => {
    // Сидорова — «сопровождение»; меняем роль с 2026-12-01
    // (changeParticipantRole закрывает старый период и открывает новый).
    const { changeParticipantRole } = await import("../src/server/admin-service");
    const participation = await db.projectParticipation.findFirstOrThrow({
      where: { employeeId: tester.employeeId!, projectId: supProjectId },
    });
    const changed = await changeParticipantRole(db, admin(), {
      participationId: participation.id,
      role: "Старший тестировщик",
      validFrom: D("2026-12-01"),
    });
    expect(changed).toEqual({ ok: true });

    // Проект виден в табеле...
    const sheet = await timesheetWeek(db, tester.employeeId, D("2026-11-30"));
    expect(sheet.rows.some((r) => r.projectId === supProjectId)).toBe(true);

    // ...и ввод по дате после смены роли больше не блокируется.
    const r = await setHours(db, tester, {
      projectId: supProjectId,
      date: "2026-12-14",
      type: "HOURS",
      hours: 8,
    });
    expect(r.ok).toBe(true);

    // И по дате до смены (старый период) — тоже доступен.
    const r2 = await setHours(db, tester, {
      projectId: supProjectId,
      date: "2026-12-02",
      type: "HOURS",
      hours: 8,
    });
    expect(r2.ok).toBe(true);
  });
});

// Ревью п.2: ноль часов — записи нет, мусорные строки не создаются.
describe("ревью п.2: ввод нуля", () => {
  it("0 часов в день без записи ничего не создаёт", async () => {
    const day = "2026-11-18";
    const before = await db.timeEntry.count({
      where: { employeeId: dev.employeeId!, projectId: mainProjectId, date: D(day) },
    });
    expect(before).toBe(0);

    const r = await setHours(db, dev, {
      projectId: mainProjectId,
      date: day,
      type: "HOURS",
      hours: 0,
      confirmed: true,
    });
    expect(r.ok).toBe(true);
    expect(
      await db.timeEntry.count({
        where: { employeeId: dev.employeeId!, projectId: mainProjectId, date: D(day) },
      }),
    ).toBe(0);
  });

  it("массовый ввод с нулём ничего не создаёт", async () => {
    const fresh = await bulkFill(db, tester, {
      projectId: (await db.project.findFirstOrThrow({ where: { name: "Простой" } })).id,
      monday: "2026-11-09",
      hours: 0,
    });
    expect(fresh.ok).toBe(false); // заполнений нет — пустой результат, а не мусор
  });
});
