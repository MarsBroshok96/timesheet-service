import { describe, expect, it } from "vitest";
import { normHoursFor, validateEntry } from "./calendar";
import type { NormDay } from "./calendar";

const workday = (ymd: string): NormDay => ({ date: ymd, kind: "WORKDAY", normHours: 8 });

describe("валидация списания по календарю (EPIC #30, решение 5)", () => {
  it("норма дня = норма часов × ставка", () => {
    expect(normHoursFor(workday("2026-01-05"), 800)).toBe(6400);
  });

  it("в рабочий день совпадение с нормой — без предупреждения", () => {
    expect(
      validateEntry({ day: workday("2026-01-05"), ratePerHour: 800, type: "HOURS", hours: 6400 }),
    ).toBeNull();
  });

  it("в рабочий день расхождение с нормой — предупреждение DEVIATION", () => {
    const issue = validateEntry({
      day: workday("2026-01-05"),
      ratePerHour: 800,
      type: "HOURS",
      hours: 3200,
    });
    expect(issue).toEqual({ code: "DEVIATION", expected: 6400, actual: 3200 });
  });

  it("в выходной списание часов возможно только переработкой с комментарием", () => {
    const sunday: NormDay = { date: "2026-01-04", kind: "WEEKEND", normHours: 0 };
    expect(
      validateEntry({ day: sunday, ratePerHour: 800, type: "HOURS", hours: 800 }),
    ).toEqual({ code: "DEVIATION", expected: 0, actual: 800 });
    expect(
      validateEntry({ day: sunday, ratePerHour: 800, type: "OVERTIME", hours: 800 }),
    ).toEqual({ code: "OVERTIME_ON_NONWORKING_WITHOUT_COMMENT" });
    expect(
      validateEntry({ day: sunday, ratePerHour: 800, type: "OVERTIME", hours: 800, comment: "смена" }),
    ).toBeNull();
  });

  it("в рабочий день переработка не фиксируется", () => {
    expect(
      validateEntry({
        day: workday("2026-01-05"),
        ratePerHour: 800,
        type: "OVERTIME",
        hours: 800,
        comment: "смена",
      }),
    ).toEqual({ code: "OVERTIME_ON_WORKDAY_FORBIDDEN" });
  });
});