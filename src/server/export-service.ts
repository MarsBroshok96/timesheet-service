// Задача #9 (US-30-6): выгрузка списаний за месяц в Excel (.xlsx).
// Строки — доменный модуль (src/domain/export.ts): полная ширина месяца,
// «Тип списания», ставка-роль-тип оформления на дату, разделение строк
// по периодам ставки и роли. Права: администратор и РП (по своим проектам).

import * as XLSX from "xlsx";
import type { PrismaClient } from "@prisma/client";
import type { SessionUser } from "./auth";
import { isAdmin } from "./auth";
import { buildExportRows, monthDates } from "../domain/export";
import { valueOnDate, type Period } from "../domain/periods";
import { managedProjects } from "./approval-service";

const WEEKDAYS_RU = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

const dayHeader = (date: Date): string =>
  `${String(date.getUTCDate()).padStart(2, "0")}.${String(date.getUTCMonth() + 1).padStart(2, "0")} (${WEEKDAYS_RU[date.getUTCDay()]})`;

export interface ExportOptions {
  year: number;
  month: number; // 1–12
  projectId?: number;
}

/**
 * Разбор параметров выгрузки (ревью п.4): нечисловой месяц/год — отказ
 * с понятным сообщением (400 в route), а не внутренняя ошибка.
 */
export const parseExportParams = (params: {
  year?: string | null;
  month?: string | null;
}): { year: number; month: number } | { error: string } => {
  const year = Number(params.year ?? new Date().getUTCFullYear());
  const month = Number(params.month ?? new Date().getUTCMonth() + 1);
  if (!Number.isInteger(year) || year < 1970 || year > 2200) {
    return { error: "Некорректный год" };
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return { error: "Некорректный месяц (1–12)" };
  }
  return { year, month };
};

/** Разрешение на выгрузку: админ — все проекты, РП — только свои. */
export const exportScope = async (
  db: PrismaClient,
  actor: SessionUser,
  projectId?: number,
): Promise<{ projectIds: number[] } | { error: string }> => {
  const projects = await managedProjects(db, actor, new Date());
  if (projects.length === 0) {
    return { error: isAdmin(actor) ? "Нет проектов" : "Выгрузка доступна РП проекта или администратору" };
  }
  const projectIds = projects.map((p) => p.id).filter((id) => (projectId ? id === projectId : true));
  if (projectIds.length === 0) return { error: "Проект вам не доступен" };
  return { projectIds };
};

/** Формирование xlsx-файла выгрузки за месяц. */
export const exportMonthXlsx = async (
  db: PrismaClient,
  actor: SessionUser,
  options: ExportOptions,
): Promise<{ filename: string; buffer: Buffer } | { error: string }> => {
  const scope = await exportScope(db, actor, options.projectId);
  if ("error" in scope) return { error: scope.error };

  const dates = monthDates(options.year, options.month);
  const monthStart = dates[0];
  const monthEnd = dates[dates.length - 1];

  // Приёмка п.3: в выгрузке РП — и согласованные записи его команды
  // по тех. проектам (отпуск, больничный, простой, неполная ставка).
  const teamParts = await db.projectParticipation.findMany({
    where: { projectId: { in: scope.projectIds } },
  });
  const teamEmployeeIds = [
    ...new Set(
      teamParts
        .filter(
          (p) => p.validFrom <= monthEnd && (p.validTo === null || monthStart <= p.validTo),
        )
        .map((p) => p.employeeId),
    ),
  ];
  const techProjects = await db.project.findMany({ where: { isTechnical: true } });
  const techProjectIds = techProjects.map((p) => p.id);

  const [employees, allEntries, rateRows, typeRows, roleRows] = await Promise.all([
    db.employee.findMany(),
    db.timeEntry.findMany({
      where: {
        date: { gte: monthStart, lte: monthEnd },
        status: "APPROVED", // выгрузка — согласованные списания
        OR: [
          { projectId: { in: scope.projectIds } },
          { projectId: { in: techProjectIds }, employeeId: { in: teamEmployeeIds } },
        ],
      },
    }),
    db.employeeRatePeriod.findMany(),
    db.employeeEmploymentPeriod.findMany({ include: { employmentType: true } }),
    db.projectParticipation.findMany(),
  ]);
  // Проекты для строк: свои + тех. (их названия нужны для «Типа списания»).
  const scopeProjects = await db.project.findMany({ where: { id: { in: scope.projectIds } } });
  const projects = [...scopeProjects, ...techProjects];

  const ratePeriodsByEmployee = new Map<number, Period<number>[]>();
  for (const p of rateRows) {
    const list = ratePeriodsByEmployee.get(p.employeeId) ?? [];
    list.push({ value: p.rate, validFrom: p.validFrom, validTo: p.validTo });
    ratePeriodsByEmployee.set(p.employeeId, list);
  }
  const typePeriodsByEmployee = new Map<number, Period<string>[]>();
  for (const p of typeRows) {
    const list = typePeriodsByEmployee.get(p.employeeId) ?? [];
    list.push({ value: p.employmentType.title, validFrom: p.validFrom, validTo: p.validTo });
    typePeriodsByEmployee.set(p.employeeId, list);
  }
  const rolePeriodsByEmployee = new Map<number, Period<{ projectId: number; role: string }>[]>();
  for (const p of roleRows) {
    const list = rolePeriodsByEmployee.get(p.employeeId) ?? [];
    list.push({
      value: { projectId: p.projectId, role: p.roleInProject },
      validFrom: p.validFrom,
      validTo: p.validTo,
    });
    rolePeriodsByEmployee.set(p.employeeId, list);
  }

  const rows = buildExportRows({
    year: options.year,
    month: options.month,
    employees: employees.map((e) => ({ id: e.id, fullName: e.fullName })),
    projects: projects.map((p) => ({ id: p.id, name: p.name, isTechnical: p.isTechnical })),
    entries: allEntries.map((e) => ({
      employeeId: e.employeeId,
      projectId: e.projectId,
      date: e.date,
      type: e.type as "HOURS" | "OVERTIME",
      hours: e.hours,
    })),
    rateOn: (employeeId, date) =>
      valueOnDate(ratePeriodsByEmployee.get(employeeId) ?? [], date),
    roleOn: (employeeId, projectId, date) => {
      const r = valueOnDate(
        (rolePeriodsByEmployee.get(employeeId) ?? []).filter((p) => p.value.projectId === projectId),
        date,
      );
      return r?.role ?? null;
    },
    employmentTypeOn: (employeeId, date) =>
      valueOnDate(typePeriodsByEmployee.get(employeeId) ?? [], date),
  });

  // Плоская таблица: заголовки в первой строке, объединённых ячеек нет.
  const header = [
    "Сотрудник",
    "Тип оформления",
    "Ставка",
    "Роль",
    "Проект",
    "Тип списания",
    ...dates.map(dayHeader),
  ];
  const aoa: (string | number | null)[][] = [header];
  for (const row of rows) {
    aoa.push([
      row.employee,
      row.employmentType,
      row.rate,
      row.role,
      row.project,
      row.writeOffType,
      ...row.days.map((h) => h ?? null), // пустые дни — пустые ячейки
    ]);
  }

  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  // Числа как числа: часы и ставка — numeric; автофильтр по всем колонкам.
  const range = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: Math.max(aoa.length - 1, 0), c: header.length - 1 },
  });
  sheet["!ref"] = range;
  sheet["!autofilter"] = { ref: range };

  const book = XLSX.utils.book_new();
  const monthName = dates[0].toLocaleDateString("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" });
  XLSX.utils.book_append_sheet(book, sheet, `Списание ${monthName}`.slice(0, 31));
  const buffer = XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;

  return {
    filename: `spisanie-${options.year}-${String(options.month).padStart(2, "0")}.xlsx`,
    buffer,
  };
};