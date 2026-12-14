// Задача #6 (US-30-3): недельный табель сотрудника.
// Видимость: свои проекты (период участия на дату) + тех. проекты.
// Блокировка дней вне периода работы (приём/увольнение) и статусов
// «на согласовании» / «согласовано». Массовый ввод — только рабочие дни.

import type { PrismaClient } from "@prisma/client";
import type { SessionUser } from "./auth";
import { validateTimeEntry } from "../domain/validation";
import { canEdit } from "../domain/statuses";
import type { CalendarDayKind, TimeEntryStatus } from "../domain/constants";

/** ok — сохранено; CONFIRM — нужно подтверждение расхождения; ERROR — нарушение. */
export type SetHoursResult =
  | { ok: true; data?: { entryId: number } }
  | { ok: false; kind: "CONFIRM"; expectedHours: number }
  | { ok: false; kind: "ERROR"; error: string };

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

export interface TimesheetDay {
  date: string; // YYYY-MM-DD
  kind: CalendarDayKind | null; // null — дня нет в справочнике (недоступен для ввода)
  active: boolean; // рабочий/сокращённый
  shortened: boolean;
  editable: boolean; // в периоде работы и не заблокирован статусом
}

export interface TimesheetCell {
  entryId: number | null;
  type: "HOURS" | "OVERTIME";
  hours: number;
  comment: string | null;
  status: string;
  returnedReason: string | null; // причина возврата — видна сотруднику
}

export interface TimesheetRow {
  projectId: number;
  name: string;
  isTechnical: boolean;
  cells: Record<string, TimesheetCell | null>; // YYYY-MM-DD → запись
  weekTotal: number;
  /** Дни вне срока назначения в проекте (Д5): ввод закрыт. */
  daysOutOfAssignment: Record<string, boolean>;
}

const D = (s: string): Date => new Date(`${s}T00:00:00Z`);
const ymd = (d: Date): string => d.toISOString().slice(0, 10);

/** Понедельник недели, содержащей дату (UTC). */
export const mondayOf = (date: Date): Date => {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d;
};

export const weekDates = (monday: Date): Date[] =>
  Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * 24 * 3600 * 1000));

// ---------- Чтение табеля ----------

export const timesheetWeek = async (
  db: PrismaClient,
  employeeId: number | null,
  monday: Date,
) => {
  const dates = weekDates(monday);
  const now = new Date();

  // Дни календаря и период работы сотрудника.
  const days = await Promise.all(
    dates.map(async (d) => {
      const cal = await db.calendarDay.findUnique({ where: { date: d } });
      return {
        date: d,
        kind: cal?.kind ?? null,
        normHours: cal?.normHours ?? null,
      };
    }),
  );

  // Периоды работы сотрудника (приём/увольнение).
  const employments = employeeId
    ? await db.employeeEmploymentPeriod.findMany({ where: { employeeId } })
    : [];

  const employedOn = (d: Date): boolean =>
    employments.some((p) => p.validFrom <= d && (p.validTo === null || d <= p.validTo));

  const dayViews: TimesheetDay[] = days.map((d) => ({
    date: ymd(d.date),
    kind: (d.kind as CalendarDayKind | null) ?? null,
    active: d.kind === "WORKDAY" || d.kind === "SHORTENED",
    shortened: d.kind === "SHORTENED",
    // День доступен, если есть в календаре и сотрудник работает в эту дату.
    editable: d.kind !== null && employedOn(d.date),
  }));

  // Проекты: свои (в периоде на дату понедельника…недели) + тех.
  const participations = employeeId
    ? await db.projectParticipation.findMany({
        where: { employeeId, project: { isTechnical: false } },
        include: { project: true },
      })
    : [];
  const weekEnd = new Date(dates[6].getTime());
  const ownProjects = participations
    .filter((p) => p.validFrom <= weekEnd && (p.validTo === null || dates[0] <= p.validTo))
    .map((p) => ({ id: p.projectId, name: p.project.name, isTechnical: false }));
  const technical = await db.project.findMany({
    where: { isTechnical: true, archived: false },
    orderBy: { id: "asc" },
  });
  const projects = [
    ...ownProjects,
    ...technical.map((p) => ({ id: p.id, name: p.name, isTechnical: true })),
  ];

  // Записи недели.
  const entries = employeeId
    ? await db.timeEntry.findMany({
        where: {
          employeeId,
          date: { gte: dates[0], lte: dates[6] },
          projectId: { in: projects.map((p) => p.id) },
        },
      })
    : [];

  const rows: TimesheetRow[] = projects.map((p) => {
    const cells: Record<string, TimesheetCell | null> = {};
    const daysOutOfAssignment: Record<string, boolean> = {};
    let weekTotal = 0;
    for (const d of dayViews) {
      const e = entries.find((x) => x.projectId === p.id && ymd(x.date) === d.date);
      cells[d.date] = e
        ? {
            entryId: e.id,
            type: e.type as "HOURS" | "OVERTIME",
            hours: e.hours,
            comment: e.comment,
            status: e.status,
            returnedReason: e.returnedReason,
          }
        : null;
      if (e) weekTotal += e.hours;
      // Д5: свой проект — ввод закрыт вне срока назначения; тех. проекты — всегда доступны.
      daysOutOfAssignment[d.date] =
        !p.isTechnical &&
        !participations.some(
          (x) =>
            x.projectId === p.id &&
            x.validFrom <= new Date(`${d.date}T00:00:00Z`) &&
            (x.validTo === null || new Date(`${d.date}T00:00:00Z`) <= x.validTo),
        );
    }
    return {
      projectId: p.id,
      name: p.name,
      isTechnical: p.isTechnical,
      cells,
      weekTotal,
      daysOutOfAssignment,
    };
  });

  // Суммы за день и за неделю.
  const dayTotals: Record<string, number> = {};
  let weekGrandTotal = 0;
  for (const d of dayViews) {
    dayTotals[d.date] = entries
      .filter((e) => ymd(e.date) === d.date)
      .reduce((s, e) => s + e.hours, 0);
    weekGrandTotal += dayTotals[d.date];
  }

  return { days: dayViews, rows, dayTotals, weekGrandTotal, today: ymd(now) };
};

// ---------- Запись часов ----------

interface SetHoursInput {
  projectId: number;
  date: string; // YYYY-MM-DD
  type: "HOURS" | "OVERTIME";
  hours: number;
  comment?: string | null;
  confirmed?: boolean; // подтверждение после предупреждения о расхождении
}

const projectVisibleTo = async (
  db: PrismaClient,
  employeeId: number | null,
  projectId: number,
  on: Date,
): Promise<"own" | "technical" | null> => {
  const project = await db.project.findUnique({ where: { id: projectId } });
  if (!project || project.archived) return null;
  if (project.isTechnical) return "technical";
  if (employeeId === null) return null;
  // Ревью (BLOCK): у сотрудника может быть несколько периодов участия
  // (смена роли, продление срока) — доступ проверяем по периоду,
  // ПОКРЫВАЮЩЕМУ дату, а не по первой попавшейся записи.
  const periods = await db.projectParticipation.findMany({
    where: { employeeId, projectId },
  });
  if (periods.some((p) => p.validFrom <= on && (p.validTo === null || on <= p.validTo))) {
    return "own";
  }
  return null;
};

/**
 * Ввод часов в ячейку. Возвращает:
 *  - ok — сохранено;
 *  - CONFIRM — расхождение с нормой, нужно ручное подтверждение (confirmed=true);
 *  - error — нарушение правил (права, период работы, комментарий переработки…).
 */
export const setHours = async (
  db: PrismaClient,
  actor: SessionUser,
  input: SetHoursInput,
): Promise<SetHoursResult> => {
  if (actor.employeeId === null) return { ok: false, kind: "ERROR", error: "Нет профиля сотрудника" };
  const date = D(input.date);

  // Только свои и тех. проекты, только в периоде работы (ST-06).
  const visibility = await projectVisibleTo(db, actor.employeeId, input.projectId, date);
  if (!visibility) {
    return {
      ok: false,
      kind: "ERROR",
      error: "Проект недоступен на эту дату — вне срока назначения в проекте",
    };
  }

  const employments = await db.employeeEmploymentPeriod.findMany({
    where: { employeeId: actor.employeeId },
  });
  if (!employments.some((p) => p.validFrom <= date && (p.validTo === null || date <= p.validTo))) {
    return { ok: false, kind: "ERROR", error: "Дата вне периода работы сотрудника" };
  }

  const cal = await db.calendarDay.findUnique({ where: { date } });
  if (!cal) return { ok: false, kind: "ERROR", error: "Дня нет в производственном календаре" };

  // Тех. проекты — по тем же правилам, но без переработок (US-30-3 spec).
  if (visibility === "technical" && input.type === "OVERTIME") {
    return { ok: false, kind: "ERROR", error: "Переработка в тех. проектах не фиксируется" };
  }

  const ratePeriods = await db.employeeRatePeriod.findMany({
    where: { employeeId: actor.employeeId },
  });
  const rate =
    ratePeriods
      .filter((p) => p.validFrom <= date && (p.validTo === null || date <= p.validTo))
      .sort((a, b) => a.validFrom.getTime() - b.validFrom.getTime())
      .at(-1)?.rate ?? null;

  // Запись существует — редактировать можно только черновик/возвращённое.
  const existing = await db.timeEntry.findUnique({
    where: {
      employeeId_projectId_date_type: {
        employeeId: actor.employeeId,
        projectId: input.projectId,
        date,
        type: input.type,
      },
    },
  });
  if (existing && !canEdit(existing.status as TimeEntryStatus)) {
    return { ok: false, kind: "ERROR", error: "Запись на согласовании или согласована — не редактируется" };
  }

  // Ноль часов — «записи нет» (ревью п.2): существующую удаляем, новую
  // с нулём НЕ создаём. Очистка ячейки — не расхождение с нормой,
  // поэтому обрабатываем до валидации отклонения.
  if (input.hours === 0) {
    if (existing) {
      await db.timeEntry.delete({ where: { id: existing.id } });
    }
    return { ok: true, data: { entryId: 0 } };
  }

  const validation = validateTimeEntry({
    entry: {
      employeeId: actor.employeeId,
      projectId: input.projectId,
      date,
      type: input.type,
      hours: input.hours,
      comment: input.comment,
    },
    day: { kind: cal.kind as CalendarDayKind, normHours: cal.normHours },
    technicalProjectIds: (await db.project.findMany({ where: { isTechnical: true } })).map(
      (p) => p.id,
    ),
    participations: (await db.projectParticipation.findMany({
      where: { employeeId: actor.employeeId },
    })).map((p) => ({ projectId: p.projectId, validFrom: p.validFrom, validTo: p.validTo })),
    employments,
    rate,
  });

  if (validation.issues.length > 0) {
    return { ok: false, kind: "ERROR", error: validation.issues[0] };
  }
  if (validation.needsConfirmation && !input.confirmed) {
    return { ok: false, kind: "CONFIRM", expectedHours: validation.expectedHours ?? 0 };
  }

  const entry = await db.timeEntry.upsert({
    where: {
      employeeId_projectId_date_type: {
        employeeId: actor.employeeId,
        projectId: input.projectId,
        date,
        type: input.type,
      },
    },
    update: { hours: input.hours, comment: input.comment ?? null, status: "DRAFT", returnedReason: null },
    create: {
      employeeId: actor.employeeId,
      projectId: input.projectId,
      date,
      type: input.type,
      hours: input.hours,
      comment: input.comment ?? null,
      status: "DRAFT",
    },
  });
  return { ok: true, data: { entryId: entry.id } };
};

/** Массовый ввод: значение во все РАБОЧИЕ дни недели по проекту. */
export const bulkFill = async (
  db: PrismaClient,
  actor: SessionUser,
  input: { projectId: number; monday: string; hours: number },
): Promise<ActionResult<{ filled: number }>> => {
  if (actor.employeeId === null) return { ok: false, error: "Нет профиля сотрудника" };
  if (input.hours <= 0) return { ok: false, error: "Часы должны быть больше нуля" };
  const monday = D(input.monday);
  const dates = weekDates(monday);
  let filled = 0;
  const errors: string[] = [];

  for (const date of dates) {
    const cal = await db.calendarDay.findUnique({ where: { date } });
    if (!cal || (cal.kind !== "WORKDAY" && cal.kind !== "SHORTENED")) continue; // только рабочие
    // Массовый ввод — явное действие: расхождение с нормой не переспрашиваем
    // по каждому дню (подтверждение по одному — в ячейке).
    const r = await setHours(db, actor, {
      projectId: input.projectId,
      date: ymd(date),
      type: "HOURS",
      hours: input.hours,
      confirmed: true,
    });
    if (r.ok) filled++;
    else if (r.kind === "ERROR") errors.push(`${ymd(date)}: ${r.error}`);
  }

  if (filled === 0) {
    return { ok: false, error: errors.join("; ") || "Нет доступных рабочих дней" };
  }
  return { ok: true, data: { filled } };
};