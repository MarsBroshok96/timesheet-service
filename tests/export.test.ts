// Задача #9 (ST-05): автотесты выгрузки в Excel.
// Критерии US-30-6: один лист, заголовки в первой строке, без объединённых
// ячеек; дневных колонок — ровно по дням месяца; пустые дни — пустые ячейки;
// «Тип списания» — часы/переработки; смена ставки внутри месяца — отдельные
// строки; не-РП/не-админ файл не получает.

import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { PrismaClient } from "@prisma/client";
import { seedDemo } from "../prisma/seed-demo";
import { setHours } from "../src/server/timesheet-service";
import { exportMonthXlsx, exportScope } from "../src/server/export-service";
import type { SessionUser } from "../src/server/auth";

const DB_PATH = `/tmp/spisanie-export-test-${process.pid}.db`;
const DATABASE_URL = `file:${DB_PATH}`;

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
let stranger: SessionUser;
let admin: SessionUser;
let mainProjectId = 0;
let devEmployeeId = 0;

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
  devEmployeeId = (await db.user.findUniqueOrThrow({ where: { login: "ivanov" } })).employeeId!;

  const dev = await mk("ivanov");
  // Согласованные записи ноября 2026: 09–13 (переработка 14-го — тоже).
  for (const date of ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"]) {
    await setHours(db, dev, { projectId: mainProjectId, date, type: "HOURS", hours: 8 });
  }
  await setHours(db, dev, {
    projectId: mainProjectId,
    date: "2026-11-14",
    type: "OVERTIME",
    hours: 4,
    comment: "смена",
  });
  const entries = await db.timeEntry.findMany({
    where: { employeeId: devEmployeeId, projectId: mainProjectId },
  });
  for (const e of entries) {
    await db.timeEntry.update({
      where: { id: e.id },
      data: { status: "APPROVED", decidedAt: new Date(), decidedByUserId: pm.id },
    });
  }

  // Смена ставки с 15.11.2026: 1 → 0,5 (для разделения строк).
  const currentRate = await db.employeeRatePeriod.findFirstOrThrow({
    where: { employeeId: devEmployeeId, validTo: null },
  });
  await db.employeeRatePeriod.update({
    where: { id: currentRate.id },
    data: { validTo: new Date("2026-11-14T00:00:00Z") },
  });
  await db.employeeRatePeriod.create({
    data: { employeeId: devEmployeeId, rate: 0.5, validFrom: new Date("2026-11-15T00:00:00Z") },
  });
}, 300_000);

describe("ST-04: права", () => {
  it("РП и админ получают файл, посторонний сотрудник — отказ", async () => {
    const okPm = await exportMonthXlsx(db, pm, { year: 2026, month: 11 });
    expect("error" in okPm).toBe(false);
    const okAdmin = await exportMonthXlsx(db, admin, { year: 2026, month: 11 });
    expect("error" in okAdmin).toBe(false);
    const denied = await exportMonthXlsx(db, stranger, { year: 2026, month: 11 });
    expect("error" in denied && denied.error).toContain("РП");
    // scope: чужой проект РП — отказ.
    const sup = (await db.project.findFirstOrThrow({ where: { name: "Ультиматек: сопровождение" } })).id;
    const scope = await exportScope(db, pm, sup);
    expect("error" in scope).toBe(true);
  });
});

describe("ST-01…ST-03, ST-05: структура файла", () => {
  const load = async (actor: SessionUser) => {
    const r = await exportMonthXlsx(db, actor, { year: 2026, month: 11 });
    expect("error" in r).toBe(false);
    if ("error" in r) throw new Error(r.error);
    const book = XLSX.read(r.buffer, { type: "buffer" });
    return { filename: r.filename, book, sheet: book.Sheets[book.SheetNames[0]] };
  };

  it("один лист, заголовки в первой строке, объединённых ячеек нет", async () => {
    const { book } = await load(pm);
    expect(book.SheetNames.length).toBe(1);
  });

  it("дневных колонок — ровно по дням месяца (ноябрь — 30), пустые дни — пустые", async () => {
    const { sheet } = await load(pm);
    const aoa = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      raw: true,
      defval: null,
    });
    const header = aoa[0];
    // 6 служебных колонок + 30 дней.
    expect(header.length).toBe(6 + 30);
    expect(header[0]).toBe("Сотрудник");
    expect(header[5]).toBe("Тип списания");
    expect(String(header[6])).toContain("01.11");
    expect(String(header[35])).toContain("30.11");
    // Заголовок дня — дата (день недели).
    expect(String(header[6])).toContain("(");
    // Данные начинаются со второй строки, колонка «Тип списания» заполнена.
    const dataRows = aoa.slice(1);
    expect(dataRows.length).toBeGreaterThan(0);
    for (const row of dataRows) {
      expect(row[5]).toBeTruthy();
    }
    // 01.11 (воскресенье) — пустая ячейка, 09.11 — 8.
    const devRow = dataRows.find((r) => r[0] === "Иванов Иван Иванович" && r[5] === "часы")!;
    expect(devRow[6]).toBeNull(); // 01.11 — нет списания
    expect(devRow[14]).toBe(8); // 09.11 (7-я дневная колонка + 6)
    expect(devRow[25]).toBeNull(); // 20.11 — пусто
    // Переработка — отдельная строка с «переработками».
    const overtimeRow = dataRows.find(
      (r) => r[0] === "Иванов Иван Иванович" && r[5] === "переработки",
    )!;
    expect(overtimeRow[19]).toBe(4); // 14.11 — суббота
  });

  it("«Тип списания»: часы и переработки; числа — числами; автофильтр задан", async () => {
    const { sheet } = await load(pm);
    expect(sheet["!autofilter"]).toBeDefined();
    expect(sheet["!merges"]).toBeUndefined(); // объединённых ячеек нет

    const aoa = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      raw: true,
      defval: null,
    });
    const dataRows = aoa.slice(1);
    const types = dataRows.map((r) => r[5]);
    expect(types).toContain("часы");
    expect(types).toContain("переработки");
    // Часы — числа, не строки.
    const devRow = dataRows.find((r) => r[5] === "часы")!;
    expect(typeof devRow[14]).toBe("number");
  });

  it("смена ставки внутри месяца разделяет строки (до — 1, после — 0,5)", async () => {
    const { sheet } = await load(pm);
    const aoa = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      raw: true,
      defval: null,
    });
    const dataRows = aoa.slice(1).filter((r) => r[0] === "Иванов Иван Иванович" && r[5] === "часы");
    // Ставки 1 и 0,5 — но записей после 15.11 нет (мы сеяли только 09–14),
    // поэтому строки с 0,5 не будет. Проверяем, что строки по ставке не слиплись:
    expect(dataRows.every((r) => r[14] === 8)).toBe(true);
    // Добавим запись на 16.11 со ставкой 0,5.
    const dev = await mk("ivanov");
    await setHours(db, dev, { projectId: mainProjectId, date: "2026-11-16", type: "HOURS", hours: 4, confirmed: true });
    await db.timeEntry.updateMany({
      where: { employeeId: devEmployeeId, projectId: mainProjectId, date: new Date("2026-11-16T00:00:00Z") },
      data: { status: "APPROVED", decidedAt: new Date(), decidedByUserId: pm.id },
    });
    const r2 = await exportMonthXlsx(db, pm, { year: 2026, month: 11 });
    if ("error" in r2) throw new Error(r2.error);
    const sheet2 = XLSX.read(r2.buffer, { type: "buffer" }).Sheets[
      XLSX.read(r2.buffer, { type: "buffer" }).SheetNames[0]
    ];
    const aoa2 = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet2, {
      header: 1,
      raw: true,
      defval: null,
    });
    const devRows = aoa2.slice(1).filter((r) => r[0] === "Иванов Иван Иванович" && r[5] === "часы");
    expect(devRows.length).toBe(2); // до 15.11 (ставка 1) и после (0,5)
    expect(devRows.some((r) => r[2] === 1)).toBe(true);
    expect(devRows.some((r) => r[2] === 0.5)).toBe(true);
  });
});

describe("ревью п.4: параметры выгрузки", () => {
  it("нечисловой месяц — отказ с сообщением, не NaN", async () => {
    const { parseExportParams } = await import("../src/server/export-service");
    expect(parseExportParams({ month: "abc" })).toEqual({ error: "Некорректный месяц (1–12)" });
    expect(parseExportParams({ year: "abc" })).toEqual({ error: "Некорректный год" });
    expect(parseExportParams({ month: "13" })).toEqual({ error: "Некорректный месяц (1–12)" });
    expect(parseExportParams({ year: "2026", month: "11" })).toEqual({ year: 2026, month: 11 });
    expect(parseExportParams({})).toEqual({
      year: new Date().getUTCFullYear(),
      month: new Date().getUTCMonth() + 1,
    });
  });
});

process.on("exit", () => {
  void db.$disconnect();
  for (const suffix of ["", "-journal", "-shm", "-wal"]) {
    const p = `${DB_PATH}${suffix}`;
    if (existsSync(p)) rmSync(p);
  }
});