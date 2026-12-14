// Задача #3, ST-05/ST-07: строки выгрузки за месяц (критерий приёмки 6).

import { describe, expect, it } from "vitest";
import { buildExportRows, daysInMonth, monthDates, writeOffType } from "./export";

const D = (s: string): Date => new Date(`${s}T00:00:00Z`);

const employees = [{ id: 10, fullName: "Иванов Иван Иванович" }];
const projects = [
  { id: 1, name: "Ультиматек: основная разработка", isTechnical: false },
  { id: 90, name: "Отпуск", isTechnical: true },
  { id: 91, name: "Больничный", isTechnical: true },
];

const rateOn = (employeeId: number, date: Date): number => {
  // ставка меняется 15.02.2026: 1 → 1,25 (проверка разделения строк)
  if (employeeId !== 10) return null;
  return date >= D("2026-02-15") ? 1.25 : 1;
};
const roleOn = (_employeeId: number, _projectId: number, _date: Date): string => "Разработчик";
const employmentTypeOn = (_employeeId: number, _date: Date): string => "Штат";

const input = (entries: Parameters<typeof buildExportRows>[0]["entries"]) => ({
  year: 2026,
  month: 2, // февраль — 28 дней
  employees,
  projects,
  entries,
  rateOn,
  roleOn,
  employmentTypeOn,
});

describe("выгрузка за месяц", () => {
  it("февраль 2026 — 28 дней, полная ширина месяца", () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(monthDates(2026, 2).length).toBe(28);
    expect(monthDates(2026, 1).length).toBe(31);
    expect(monthDates(2028, 2).length).toBe(29); // високосный
  });

  it("строка содержит колонки ВСЕХ дней месяца, включая дни без списаний (критерий 6)", () => {
    const rows = buildExportRows(
      input([{ employeeId: 10, projectId: 1, date: D("2026-02-09"), type: "HOURS", hours: 8 }]),
    );
    expect(rows.length).toBe(1);
    const row = rows[0];
    expect(row.days.length).toBe(28); // полная ширина февраля
    expect(row.days[8]).toBe(8); // 9-е число
    expect(row.days.filter((h) => h === null).length).toBe(27); // остальные дни пустые
    expect(row.employee).toBe("Иванов Иван Иванович");
    expect(row.project).toBe("Ультиматек: основная разработка");
    expect(row.writeOffType).toBe("часы");
  });

  it("смена ставки внутри месяца разделяет строки (до — старая, после — новая)", () => {
    const rows = buildExportRows(
      input([
        { employeeId: 10, projectId: 1, date: D("2026-02-10"), type: "HOURS", hours: 8 },
        { employeeId: 10, projectId: 1, date: D("2026-02-16"), type: "HOURS", hours: 10 },
      ]),
    );
    expect(rows.length).toBe(2);
    const byRate = Object.fromEntries(rows.map((r) => [r.rate, r]));
    expect(byRate[1].days[9]).toBe(8); // 10-е, ставка 1
    expect(byRate[1.25].days[15]).toBe(10); // 16-е, ставка 1,25
  });

  it("тип списания: часы/переработки по обычным проектам, имя тех. проекта — по тех.", () => {
    expect(writeOffType(projects[0], "HOURS")).toBe("часы");
    expect(writeOffType(projects[0], "OVERTIME")).toBe("переработки");
    expect(writeOffType(projects[1], "HOURS")).toBe("отпуск");
    expect(writeOffType(projects[2], "OVERTIME")).toBe("больничный");

    const rows = buildExportRows(
      input([
        { employeeId: 10, projectId: 90, date: D("2026-02-09"), type: "HOURS", hours: 8 },
      ]),
    );
    expect(rows[0].writeOffType).toBe("отпуск");
    expect(rows[0].project).toBe("Отпуск");
  });

  it("списания другого месяца в выгрузку не попадают", () => {
    const rows = buildExportRows(
      input([
        { employeeId: 10, projectId: 1, date: D("2026-03-09"), type: "HOURS", hours: 8 },
      ]),
    );
    expect(rows.length).toBe(0);
  });

  it("переработка и часы по одному проекту — отдельные строки", () => {
    const rows = buildExportRows(
      input([
        { employeeId: 10, projectId: 1, date: D("2026-02-07"), type: "OVERTIME", hours: 8 },
        { employeeId: 10, projectId: 1, date: D("2026-02-09"), type: "HOURS", hours: 8 },
      ]),
    );
    expect(rows.map((r) => r.writeOffType).sort()).toEqual(["переработки", "часы"]);
  });
});