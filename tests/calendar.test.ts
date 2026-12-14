// Задача #2, критерий приёмки: автотесты подтверждают —
// 1 января праздничный с нормой 0; предпраздничный сокращён (7 при обычной 8);
// норма × ставка 0,5 = половина нормы; суббота выходной.
// Данные: справочник isdayoff.ru 2025–2027 (prisma/data/, загрузка 14.12.2026).

import { describe, expect, it } from "vitest";
import { calendarRecords, type CalendarRecord } from "../prisma/calendar";
import { compareWithNorm, normHoursFor, validateEntry } from "../src/domain/calendar";

const records: CalendarRecord[] = calendarRecords();
const ymd = (d: Date): string => d.toISOString().slice(0, 10);
const byDate = (date: string): CalendarRecord => {
  const rec = records.find((r) => ymd(r.date) === date);
  if (!rec) throw new Error(`нет дня ${date} в справочнике`);
  return rec;
};
const asNormDay = (r: CalendarRecord) => ({ date: ymd(r.date), kind: r.kind, normHours: r.normHours });

describe("справочник календаря 2025–2027 (isdayoff.ru)", () => {
  it("покрывает 2025, 2026 и 2027 годы полностью, без пропусков", () => {
    expect(records.length).toBe(365 * 3); // високосных лет в диапазоне нет
    for (const year of [2025, 2026, 2027]) {
      const inYear = records.filter((r) => r.date.getUTCFullYear() === year);
      expect(inYear.length).toBe(365);
      expect(inYear[0].date).toEqual(new Date(Date.UTC(year, 0, 1)));
      expect(inYear.at(-1)!.date).toEqual(new Date(Date.UTC(year, 11, 31)));
    }
  });

  it("нормы согласованы с типом дня: рабочий 8, сокращённый 7, нерабочий 0", () => {
    for (const r of records) {
      const expected = r.kind === "WORKDAY" ? 8 : r.kind === "SHORTENED" ? 7 : 0;
      expect(r.normHours).toBe(expected);
    }
  });

  it("1 января — праздничный день с нормой 0", () => {
    const jan1 = byDate("2026-01-01");
    expect(jan1.kind).toBe("HOLIDAY");
    expect(jan1.normHours).toBe(0);
  });

  it("суббота — выходной (07.02.2026, не праздник)", () => {
    const sat = byDate("2026-02-07");
    expect(sat.date.getUTCDay()).toBe(6);
    expect(sat.kind).toBe("WEEKEND");
    expect(sat.normHours).toBe(0);
  });

  it("предпраздничный день — сокращённый, норма 7 при обычной 8", () => {
    const shortened = records.filter((r) => r.kind === "SHORTENED");
    expect(shortened.length).toBeGreaterThan(0); // pre=1 отдаёт сокращённые дни
    const first = shortened[0];
    expect(first.normHours).toBe(7);
    // Рабочая норма обычного дня для сравнения: 8.
    expect(byDate("2026-02-09").normHours).toBe(8);
    // По данным isdayoff.ru сокращённые дни 2026: 30.04, 08.05, 11.06, 03.11.
    expect(
      shortened.filter((r) => r.date.getUTCFullYear() === 2026).map((r) => ymd(r.date)),
    ).toEqual(["2026-04-30", "2026-05-08", "2026-06-11", "2026-11-03"]);
  });
});

describe("доменные функции норм (задача #2, ST-03)", () => {
  it("норма дня × ставка 0,5 = половина нормы", () => {
    const workday = byDate("2026-02-09"); // понедельник, норма 8
    expect(normHoursFor(asNormDay(workday), 0.5)).toBe(4);
    const shortened = byDate("2026-11-03"); // предпраздничный перед 04.11, норма 7
    expect(normHoursFor(asNormDay(shortened), 0.5)).toBe(3.5);
  });

  it("сравнение списанных часов с нормой", () => {
    expect(compareWithNorm(8, 4)).toBe("LESS");
    expect(compareWithNorm(8, 8)).toBe("EQUAL");
    expect(compareWithNorm(8, 10)).toBe("GREATER");
  });

  it("сравнение списанных часов с нормой: меньше / равно / больше", () => {
    expect(compareWithNorm(8, 4)).toBe("LESS");
    expect(compareWithNorm(8, 8)).toBe("EQUAL");
    expect(compareWithNorm(8, 10)).toBe("GREATER");
  });

  it("валидация по календарю на данных справочника (ставка — доля)", () => {
    const workday = asNormDay(byDate("2026-02-09"));
    expect(validateEntry({ day: workday, rate: 1, type: "HOURS", hours: 4 })).toEqual({
      code: "DEVIATION",
      expected: 8,
      actual: 4,
    });
    expect(validateEntry({ day: workday, rate: 1, type: "HOURS", hours: 8 })).toBeNull();
    const sat = asNormDay(byDate("2026-02-07"));
    expect(validateEntry({ day: sat, rate: 1, type: "OVERTIME", hours: 8 })).toEqual({
      code: "OVERTIME_ON_NONWORKING_WITHOUT_COMMENT",
    });
    expect(
      validateEntry({ day: sat, rate: 1, type: "OVERTIME", hours: 8, comment: "смена" }),
    ).toBeNull();
  });
});