// Генерация производственного календаря РФ для сида.
// Источник isdayoff.ru с хоста разработки недоступен (интернета нет),
// поэтому календарь генерируется по правилу: выходные суббота/воскресенье,
// праздники — фиксированный список нерабочих дней по ТК РФ.
// Задача #2 (производственный календарь) сверяет его с постановлением
// и фиксирует данные в репозитории как справочник.

import type { CalendarDayKind } from "../src/domain/constants";

/** Нерабочие праздничные дни по ст. 112 ТК РФ (месяц, день). */
const HOLIDAYS: ReadonlySet<string> = new Set([
  "01-01",
  "01-02",
  "01-03",
  "01-04",
  "01-05",
  "01-06",
  "01-07",
  "01-08",
  "02-23",
  "03-08",
  "05-01",
  "05-09",
  "06-12",
  "11-04",
]);

const md = (d: Date): string =>
  `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;

export const dayKind = (date: Date): CalendarDayKind => {
  // Праздник имеет приоритет над выходным: суббота/воскресенье,
  // совпавшее с праздником, — праздничный день.
  if (HOLIDAYS.has(md(date))) return "HOLIDAY";
  const dow = date.getUTCDay(); // 0 вс … 6 сб
  if (dow === 0 || dow === 6) return "WEEKEND";
  return "WORKDAY";
};

/** Норма часов: рабочий день 8 ч, предпраздничный сокращён 7 ч. */
export const dayNorm = (date: Date): { kind: CalendarDayKind; normHours: number } => {
  const kind = dayKind(date);
  if (kind === "WEEKEND" || kind === "HOLIDAY") return { kind, normHours: 0 };
  // Предпраздничный рабочий день — сокращён на 1 час (ст. 95 ТК РФ).
  const next = new Date(date.getTime() + 24 * 3600 * 1000);
  const shortened = HOLIDAYS.has(md(next)) && next.getUTCDay() !== 0 && next.getUTCDay() !== 6;
  return shortened
    ? { kind: "SHORTENED", normHours: 7 }
    : { kind: "WORKDAY", normHours: 8 };
};

export const calendarYear = (year: number) => {
  const days: { date: Date; kind: CalendarDayKind; normHours: number }[] = [];
  for (
    let d = new Date(Date.UTC(year, 0, 1));
    d.getUTCFullYear() === year;
    d = new Date(d.getTime() + 24 * 3600 * 1000)
  ) {
    const { kind, normHours } = dayNorm(d);
    days.push({ date: new Date(Date.UTC(year, d.getUTCMonth(), d.getUTCDate())), kind, normHours });
  }
  return days;
};