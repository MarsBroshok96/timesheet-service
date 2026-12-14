// Задача #8 (US-30-5): сводная таблица РП.
// Сотрудник × день: часы, норма (норма дня × ставка на дату), отклонение
// (меньше/равно/больше), переработка в выходной. Разворот — по проектам.
// Права: только РП (его проекты) или администратор.

import type { PrismaClient } from "@prisma/client";
import type { SessionUser } from "./auth";
import { isAdmin } from "./auth";
import { compareWithNorm } from "../domain/calendar";
import { valueOnDate, type Period } from "../domain/periods";
import { managedProjects } from "./approval-service";
import { mondayOf, weekDates } from "./timesheet-service";

const ymd = (d: Date): string => d.toISOString().slice(0, 10);

export interface SummaryCell {
  date: string;
  norm: number | null; // норма дня × ставка на дату (для рабочих дней)
  actual: number; // списано за день
  deviation: "LESS" | "EQUAL" | "GREATER" | null; // только для рабочих дней
  overtime: boolean; // часы в выходной/праздничный
}

export interface SummaryProjectRow {
  projectId: number;
  project: string;
  cells: { date: string; hours: number }[];
  total: number;
}

export interface SummaryEmployeeRow {
  key: number;
  employee: string;
  employeeId: number;
  cells: SummaryCell[];
  weekTotal: number;
  projects: SummaryProjectRow[]; // разворот строки
}

/** Сводная таблица команды за неделю. statusFilter: "all" | "approved". */
export const summaryWeek = async (
  db: PrismaClient,
  actor: SessionUser,
  input: {
    monday: string;
    projectId?: number;
    statusFilter?: "all" | "approved";
  },
): Promise<SummaryEmployeeRow[]> => {
  const projects = await managedProjects(db, actor, new Date());
  const projectIds = projects
    .map((p) => p.id)
    .filter((id) => (input.projectId ? id === input.projectId : true));
  if (projects.length === 0 || projectIds.length === 0) return [];

  const monday = new Date(`${input.monday}T00:00:00Z`);
  const dates = weekDates(monday);

  // Команда: участники проектов РП (действующие на неделе).
  const participations = await db.projectParticipation.findMany({
    where: { projectId: { in: projectIds } },
    include: { employee: true },
  });
  const teamMap = new Map<number, string>();
  for (const p of participations) {
    if (p.validFrom <= dates[6] && (p.validTo === null || dates[0] <= p.validTo)) {
      teamMap.set(p.employeeId, p.employee.fullName);
    }
  }

  const entries = await db.timeEntry.findMany({
    where: {
      projectId: { in: projectIds },
      date: { gte: dates[0], lte: dates[6] },
      ...(input.statusFilter === "approved" ? { status: "APPROVED" } : {}),
    },
    include: { project: true },
    orderBy: { date: "asc" },
  });

  const ratePeriods = await Promise.all(
    [...teamMap.keys()].map(async (employeeId) => {
      const periods = await db.employeeRatePeriod.findMany({ where: { employeeId } });
      return [employeeId, periods] as const;
    }),
  );
  const rates = new Map(ratePeriods);

  const rows: SummaryEmployeeRow[] = await Promise.all(
    [...teamMap.entries()].map(async ([employeeId, fullName]) => {
    const rateOn = (date: Date): number | null => {
      const periods = (rates.get(employeeId) ?? []).map((p) => ({
        value: p.rate,
        validFrom: p.validFrom,
        validTo: p.validTo,
      }));
      return valueOnDate(periods as Period<number>[], date);
    };

    // Заполняем ячейки: норма и отклонение по календарю.
    const filled: SummaryCell[] = [];
    for (const date of dates) {
      const day = await db.calendarDay.findUnique({ where: { date } });
      const kind = day?.kind ?? null;
      const normHours = day?.normHours ?? 0;
      const working = kind === "WORKDAY" || kind === "SHORTENED";
      const rate = rateOn(date);
      const norm = working && rate !== null ? normHours * rate : null;

      const dayEntries = entries.filter(
        (e) => e.employeeId === employeeId && ymd(e.date) === ymd(date),
      );
      const actual = dayEntries.reduce((s, e) => s + e.hours, 0);
      const overtime =
        !working && dayEntries.some((e) => e.type === "OVERTIME" || e.hours > 0);

      filled.push({
        date: ymd(date),
        norm,
        actual,
        deviation: working && norm !== null ? compareWithNorm(norm, actual) : null,
        overtime,
      });
    }

    // Разворот: проекты × дни.
    const projectsOfEmployee = new Map<number, string>();
    for (const e of dayEntriesAll(entries, employeeId)) {
      projectsOfEmployee.set(e.projectId, e.project.name);
    }
    const projectRows: SummaryProjectRow[] = [...projectsOfEmployee.entries()].map(
      ([projectId, name]) => {
        const dayCells = dates.map((date) => ({
          date: ymd(date),
          hours: entries
            .filter((e) => e.employeeId === employeeId && e.projectId === projectId && ymd(e.date) === ymd(date))
            .reduce((s, e) => s + e.hours, 0),
        }));
        return {
          projectId,
          project: name,
          cells: dayCells,
          total: dayCells.reduce((s, c) => s + c.hours, 0),
        };
      },
    );

      return {
        key: employeeId,
        employee: fullName,
        employeeId,
        cells: filled,
        weekTotal: filled.reduce((s, c) => s + c.actual, 0),
        projects: projectRows,
      };
    }),
  );

  return rows;
};

const dayEntriesAll = (entries: { employeeId: number; projectId: number; project: { name: string } }[], employeeId: number) =>
  entries.filter((e) => e.employeeId === employeeId);

export { mondayOf };