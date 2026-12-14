// Приёмка п.3: тех. проекты у РП. РП видит и согласовывает ВСЕ записи
// сотрудников своего проекта, включая тех. проекты; в выгрузке РП они тоже есть.
// Чужая команда (не его проекта) — не видна и не согласуется.

import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { PrismaClient } from "@prisma/client";
import { seedDemo } from "../prisma/seed-demo";
import { setHours } from "../src/server/timesheet-service";
import { approveEntry, submitEntry, teamTimesheet } from "../src/server/approval-service";
import { exportMonthXlsx } from "../src/server/export-service";
import type { SessionUser } from "../src/server/auth";

const DB_PATH = `/tmp/spisanie-acc2-test-${process.pid}.db`;
const DATABASE_URL = `file:${DB_PATH}`;

const D = (s: string): Date => new Date(`${s}T00:00:00Z`);
const db = new PrismaClient({ datasourceUrl: DATABASE_URL });

const mk = async (login: string): Promise<SessionUser> => {
  const u = await db.user.findUniqueOrThrow({ where: { login } });
  return {
    id: u.id,
    login: u.login,
    role: u.role === "SYSTEM_ADMIN" ? "SYSTEM_ADMIN" : "EMPLOYEE",
    employeeId: u.employeeId,
  };
};

let pm: SessionUser;
let tester: SessionUser; // сотрудник «сопровождения» — НЕ команда pm
let dev: SessionUser; // сотрудник pm (команда «основной разработка»)
let techProjectId = 0;
const DAY = "2026-11-11"; // среда, рабочий день

beforeAll(async () => {
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL },
    stdio: "pipe",
  });
  await seedDemo(db);
  pm = await mk("pm.petrov");
  tester = await mk("sidorova");
  dev = await mk("ivanov");
  techProjectId = (await db.project.findFirstOrThrow({ where: { name: "Отпуск" } })).id;
}, 300_000);

describe("п.3: тех. проекты у РП", () => {
  it("запись сотрудника по тех. проекту: РП видит её в табеле команды и согласовывает", async () => {
    // Разработчик (команда pm) списывает отпуск на рабочий день.
    const tech = await setHours(db, dev, {
      projectId: techProjectId,
      date: DAY,
      type: "HOURS",
      hours: 8,
      confirmed: true,
    });
    expect(tech.ok).toBe(true);
    const devEntry = await db.timeEntry.findFirstOrThrow({
      where: { employeeId: dev.employeeId!, projectId: techProjectId, date: D(DAY) },
    });
    expect((await submitEntry(db, dev, devEntry.id)).ok).toBe(true);

    // Чужой сотрудник (не команда pm) тоже списывает отпуск.
    const alien = await setHours(db, tester, {
      projectId: techProjectId,
      date: DAY,
      type: "HOURS",
      hours: 8,
      confirmed: true,
    });
    expect(alien.ok).toBe(true);
    const alienEntry = await db.timeEntry.findFirstOrThrow({
      where: { employeeId: tester.employeeId!, projectId: techProjectId, date: D(DAY) },
    });
    await submitEntry(db, tester, alienEntry.id);

    // РП видит запись СВОЕГО сотрудника в тех. проекте, чужую — нет.
    const team = await teamTimesheet(db, pm, { monday: "2026-11-09" });
    const techRows = team.filter((e) => e.projectId === techProjectId);
    expect(techRows.some((e) => e.employeeId === dev.employeeId)).toBe(true);
    expect(techRows.some((e) => e.employeeId === tester.employeeId)).toBe(false);

    // РП согласовывает запись своего сотрудника по тех. проекту.
    expect((await approveEntry(db, pm, devEntry.id)).ok).toBe(true);
    expect(
      (await db.timeEntry.findUniqueOrThrow({ where: { id: devEntry.id } })).status,
    ).toBe("APPROVED");

    // Чужую запись — не может.
    expect((await approveEntry(db, pm, alienEntry.id)).ok).toBe(false);
  });

  it("в выгрузке РП — тех. записи своей команды, чужих нет", async () => {
    // Согласуем и чужую запись через админа — она НЕ должна попасть к РП.
    const admin = await mk("admin");
    const alienEntry = await db.timeEntry.findFirstOrThrow({
      where: { employeeId: tester.employeeId!, projectId: techProjectId, date: D(DAY) },
    });
    await approveEntry(db, admin, alienEntry.id);

    const r = await exportMonthXlsx(db, pm, { year: 2026, month: 11 });
    expect("error" in r).toBe(false);
    if ("error" in r) throw new Error(r.error);
    const sheet = XLSX.read(r.buffer, { type: "buffer" }).Sheets[
      XLSX.read(r.buffer, { type: "buffer" }).SheetNames[0]
    ];
    const aoa = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      raw: true,
      defval: null,
    });
    const rows = aoa.slice(1);
    // Запись разработчика (команда pm) по «Отпуску» — есть, тип «отпуск».
    const devTech = rows.find((x) => x[0] === "Иванов Иван Иванович" && x[5] === "отпуск");
    expect(devTech).toBeTruthy();
    expect(devTech![16]).toBe(8); // 11.11 (6 служебных + 11-й день)
    // Чужой сотрудник (sidorova, не команда pm) — в выгрузке РП отсутствует.
    expect(rows.some((x) => x[0] === "Сидорова Мария Сергеевна")).toBe(false);
  });
});

process.on("exit", () => {
  void db.$disconnect();
  for (const suffix of ["", "-journal", "-shm", "-wal"]) {
    const p = `${DB_PATH}${suffix}`;
    if (existsSync(p)) rmSync(p);
  }
});