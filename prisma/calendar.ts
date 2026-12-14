// Производственный календарь РФ — данные-справочник.
// Источник: isdayoff.ru (открытый API), загружено 14.12.2026 скриптом
// scripts/fetch-calendar.sh (URL и параметры запроса — в комментарии скрипта)
// в prisma/data/calendar-ru-2025-2027.json.
// Цифра дня: 0 — рабочий, 1 — выходной или праздничный, 2 — сокращённый.
//
// Классификация нерабочих дней на HOLIDAY / WEEKEND: API не различает
// праздник и выходной, поэтому праздничными считаются дни из списка
// ст. 112 ТК РФ, прочие нерабочие — WEEKEND. Норма: рабочий 8 ч,
// сокращённый 7 ч, нерабочий 0.

import calendarData from "./data/calendar-ru-2025-2027.json";
import type { CalendarDayKind } from "../src/domain/constants";

export interface CalendarRecord {
  date: Date; // 00:00 UTC
  kind: CalendarDayKind;
  normHours: number;
}

/** Нерабочие праздничные дни по ст. 112 ТК РФ (месяц-день). */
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

interface RawYear {
  year: number;
  days: string;
}

const digitToRecord = (date: Date, digit: string): CalendarRecord => {
  switch (digit) {
    case "0":
      return { date, kind: "WORKDAY", normHours: 8 };
    case "2":
      return { date, kind: "SHORTENED", normHours: 7 };
    default: // "1"
      return {
        date,
        kind: HOLIDAYS.has(md(date)) ? "HOLIDAY" : "WEEKEND",
        normHours: 0,
      };
  }
};

const raw = calendarData as RawYear[];

/** Все дни 2025–2027 годов из справочника. */
export const calendarRecords = (): CalendarRecord[] =>
  raw.flatMap(({ year, days }) =>
    days
      .split("")
      .map((digit, i) =>
        digitToRecord(
          new Date(Date.UTC(year, 0, i + 1)), // i-й день года с 1 января
          digit,
        ),
      ),
  );

export const calendarYears = (): number[] => raw.map((y) => y.year);