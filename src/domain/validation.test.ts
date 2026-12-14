// Задача #3, ST-01/ST-02/ST-07: валидация записи и предупреждение о расхождении
// (критерии приёмки 1 и 2). Ставка — доля ставки (1 — полная).

import { describe, expect, it } from "vitest";
import { validateTimeEntry } from "./validation";

const D = (s: string): Date => new Date(`${s}T00:00:00Z`);

const base = {
  // 09.02.2026 — понедельник, рабочий день, норма 8 (справочник isdayoff.ru)
  day: { kind: "WORKDAY" as const, normHours: 8 },
  technicalProjectIds: [90, 91, 92, 93],
  participations: [{ projectId: 1, validFrom: D("2026-01-01"), validTo: null }],
  employments: [{ validFrom: D("2026-01-01"), validTo: null }],
  rate: 1,
};

const entry = {
  employeeId: 10,
  projectId: 1,
  date: D("2026-02-09"),
  type: "HOURS" as const,
  hours: 8, // норма 8 × ставка 1
};

describe("валидация записи (ST-01)", () => {
  it("корректное списание по норме — без ошибок и без подтверждения", () => {
    const r = validateTimeEntry({ entry, ...base });
    expect(r.issues).toEqual([]);
    expect(r.needsConfirmation).toBe(false);
    expect(r.expectedHours).toBe(8);
  });

  it("проект недоступен сотруднику на дату — PROJECT_NOT_AVAILABLE", () => {
    const r = validateTimeEntry({ entry: { ...entry, projectId: 42 }, ...base });
    expect(r.issues).toContain("PROJECT_NOT_AVAILABLE");
  });

  it("тех. проект доступен каждому без личного участия", () => {
    const r = validateTimeEntry({ entry: { ...entry, projectId: 90 }, ...base });
    expect(r.issues).toEqual([]);
  });

  it("дата вне приёма — OUT_OF_EMPLOYMENT", () => {
    const r = validateTimeEntry({
      entry,
      ...base,
      employments: [{ validFrom: D("2026-03-01"), validTo: null }],
    });
    expect(r.issues).toContain("OUT_OF_EMPLOYMENT");
  });

  it("часы: отрицательные, не кратные 0,5, больше 24 — отклонения", () => {
    expect(validateTimeEntry({ entry: { ...entry, hours: -1 }, ...base }).issues).toContain(
      "HOURS_NEGATIVE",
    );
    expect(validateTimeEntry({ entry: { ...entry, hours: 8.25 }, ...base }).issues).toContain(
      "HOURS_STEP",
    );
    expect(validateTimeEntry({ entry: { ...entry, hours: 24.5 }, ...base }).issues).toContain(
      "HOURS_TOO_LARGE",
    );
  });

  it("выходной без комментария — отклоняется; с комментарием — переработка (критерий 1)", () => {
    const saturday = { ...base, day: { kind: "WEEKEND" as const, normHours: 0 } };
    const noComment = validateTimeEntry({
      entry: { ...entry, date: D("2026-02-07"), type: "OVERTIME", hours: 8 },
      ...saturday,
    });
    expect(noComment.issues).toContain("OVERTIME_WITHOUT_COMMENT");

    const withComment = validateTimeEntry(
      {
        entry: {
          ...entry,
          date: D("2026-02-07"),
          type: "OVERTIME",
          hours: 8,
          comment: "смена по согласованию",
        },
        ...saturday,
      },
    );
    expect(withComment.issues).toEqual([]);
    expect(withComment.needsConfirmation).toBe(false); // нерабочий день — без нормы
  });

  it("часы (не переработка) в выходной — отклоняются", () => {
    const r = validateTimeEntry({
      ...base,
      entry: { ...entry, date: D("2026-02-07") },
      day: { kind: "WEEKEND", normHours: 0 },
    });
    expect(r.issues).toContain("HOURS_ON_NONWORKING");
  });

  it("переработка в рабочий день не фиксируется", () => {
    const r = validateTimeEntry({ entry: { ...entry, type: "OVERTIME" }, ...base });
    expect(r.issues).toContain("OVERTIME_ON_WORKDAY");
  });
});

describe("предупреждение о расхождении (ST-02, критерий 2)", () => {
  it("в рабочий день сумма != нормы дня × ставка — нужно подтверждение", () => {
    const r = validateTimeEntry({ entry: { ...entry, hours: 4 }, ...base });
    expect(r.issues).toEqual([]); // не ошибка, а предупреждение
    expect(r.needsConfirmation).toBe(true);
    expect(r.expectedHours).toBe(8);
  });

  it("совпадение с нормой — подтверждение не нужно", () => {
    expect(validateTimeEntry({ entry, ...base }).needsConfirmation).toBe(false);
  });

  it("ошибка подавляет предупреждение", () => {
    const r = validateTimeEntry({ entry: { ...entry, hours: 4, projectId: 42 }, ...base });
    expect(r.issues).toContain("PROJECT_NOT_AVAILABLE");
    expect(r.needsConfirmation).toBe(false);
  });

  it("сокращённый день: норма 7 × ставка", () => {
    const r = validateTimeEntry({
      ...base,
      entry: { ...entry, date: D("2026-11-03") },
      day: { kind: "SHORTENED", normHours: 7 },
    });
    expect(r.expectedHours).toBe(7);
    expect(r.needsConfirmation).toBe(true); // 8 != 7
  });

  it("ставка 0,5 — норма дня вдвое меньше", () => {
    const r = validateTimeEntry({
      entry: { ...entry, hours: 4 },
      ...base,
      rate: 0.5,
    });
    expect(r.issues).toEqual([]); // 4 = 8 × 0,5 — по норме
    expect(r.needsConfirmation).toBe(false);
  });
});