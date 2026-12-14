// Приёмка-3: стёртое поле — «записи нет» (0), а не возврат прежнего значения.

import { describe, expect, it } from "vitest";
import { hoursFromDraft } from "../src/components/cell-draft";

describe("приёмка-3: очистка ячейки", () => {
  it("черновика нет — сохранённое; стёртое поле — 0; введённое — своё", () => {
    const key = "7|2026-12-03";
    // черновика нет — оставляем сохранённое
    expect(hoursFromDraft({}, key, 8)).toBe(8);
    // стёртое поле (null) — «записи нет», как ввод нуля
    expect(hoursFromDraft({ [key]: null }, key, 8)).toBe(0);
    // введённое значение
    expect(hoursFromDraft({ [key]: 6 }, key, 8)).toBe(6);
    // другой ключ не влияет
    expect(hoursFromDraft({ "other": 4 }, key, 8)).toBe(8);
  });
});
