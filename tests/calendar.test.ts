import { describe, expect, it } from "vitest";
import { calendarYear, dayKind, dayNorm } from "../prisma/calendar";

describe("производственный календарь (сид)", () => {
  it("обычная суббота/воскресенье — выходные с нулевой нормой", () => {
    const sat = new Date(Date.UTC(2026, 1, 7)); // суббота, не праздник
    const sun = new Date(Date.UTC(2026, 1, 8)); // воскресенье, не праздник
    expect(dayKind(sat)).toBe("WEEKEND");
    expect(dayKind(sun)).toBe("WEEKEND");
    expect(dayNorm(sat).normHours).toBe(0);
  });

  it("праздники ТК РФ — праздничные (даже в субботу/воскресенье), норма 0", () => {
    const jan1 = new Date(Date.UTC(2026, 0, 1)); // новогодние каникулы
    const mar8 = new Date(Date.UTC(2026, 2, 8)); // 8 марта 2026 — воскресенье
    expect(dayKind(jan1)).toBe("HOLIDAY");
    expect(dayKind(mar8)).toBe("HOLIDAY"); // праздник, не выходной
    expect(dayNorm(jan1).normHours).toBe(0);
  });

  it("обычный рабочий день (не праздник, не выходной) — норма 8 часов", () => {
    const mon = new Date(Date.UTC(2026, 1, 9)); // понедельник 09.02.2026
    expect(dayKind(mon)).toBe("WORKDAY");
    expect(dayNorm(mon).normHours).toBe(8);
  });

  it("предпраздничный рабочий день сокращён до 7 часов", () => {
    const nov3 = new Date(Date.UTC(2026, 10, 3)); // вторник перед 04.11
    expect(dayNorm(nov3)).toEqual({ kind: "SHORTENED", normHours: 7 });
  });

  it("год покрывает все дни без дыр (2026 — 365, 2028 — високосный 366)", () => {
    const days2026 = calendarYear(2026);
    expect(days2026.length).toBe(365);
    expect(days2026[0].date).toEqual(new Date(Date.UTC(2026, 0, 1)));
    expect(days2026.at(-1)!.date).toEqual(new Date(Date.UTC(2026, 11, 31)));
    expect(calendarYear(2028).length).toBe(366);
  });
});