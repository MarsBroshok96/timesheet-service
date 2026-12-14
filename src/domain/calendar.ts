// Доменная логика производственного календаря.
// Без привязки к интерфейсу и к БД — чистые функции (архитектура EPIC #30).
// Данные-справочник: prisma/data/calendar-ru-2025-2027.json (isdayoff.ru).

import type { CalendarDayKind } from "./constants";

export interface NormDay {
  date: string; // YYYY-MM-DD
  kind: CalendarDayKind;
  normHours: number;
}

export const isWorkingDayKind = (kind: CalendarDayKind): boolean =>
  kind === "WORKDAY" || kind === "SHORTENED";

/** Норма часов списания за день: часовая ставка × норма дня. */
export const normHoursFor = (day: NormDay, ratePerHour: number): number =>
  day.normHours * ratePerHour;

/** Сравнение списанных часов с нормой: меньше / равно / больше. */
export type HoursCompare = "LESS" | "EQUAL" | "GREATER";

export const compareWithNorm = (norm: number, actual: number): HoursCompare =>
  actual < norm ? "LESS" : actual > norm ? "GREATER" : "EQUAL";

/**
 * Валидация расхождения (EPIC #30, решение 5):
 * - в рабочий день сумма часов != норма (норма дня × ставка) — предупреждение;
 * - в выходной/праздничный день списание возможно только как переработка
 *   и только с комментарием;
 * - в рабочий день переработка не фиксируется.
 */
export type ValidationIssue =
  | { code: "DEVIATION"; expected: number; actual: number }
  | { code: "OVERTIME_ON_NONWORKING_WITHOUT_COMMENT" }
  | { code: "OVERTIME_ON_WORKDAY_FORBIDDEN" }
  | null;

export const validateEntry = (input: {
  day: NormDay;
  ratePerHour: number;
  type: "HOURS" | "OVERTIME";
  hours: number;
  comment?: string | null;
}): ValidationIssue => {
  const working = isWorkingDayKind(input.day.kind);

  if (input.type === "OVERTIME") {
    if (working) return { code: "OVERTIME_ON_WORKDAY_FORBIDDEN" };
    if (!input.comment || input.comment.trim() === "") {
      return { code: "OVERTIME_ON_NONWORKING_WITHOUT_COMMENT" };
    }
    return null;
  }

  const expected = normHoursFor(input.day, input.ratePerHour);
  if (input.hours !== expected) {
    return { code: "DEVIATION", expected, actual: input.hours };
  }
  return null;
};