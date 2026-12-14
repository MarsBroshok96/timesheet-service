// Задача #3, ST-04/ST-07: функции «значение на дату» (критерий приёмки 5).

import { describe, expect, it } from "vitest";
import {
  employmentTypeOnDate,
  isEmployedOnDate,
  projectRoleOnDate,
  rateOnDate,
  valueOnDate,
  type Period,
} from "./periods";

const D = (s: string): Date => new Date(`${s}T00:00:00Z`);

describe("значение на дату (периоды)", () => {
  const ratePeriods: Period<number>[] = [
    { value: 800, validFrom: D("2026-01-01"), validTo: null }, // действует
    { value: 900, validFrom: D("2026-07-01"), validTo: null },
  ];

  it("до изменения — старое значение, после — новое (критерий 5)", () => {
    // 900 с 01.07 перекрывает 800: на дату после 01.07 действует последний начавшийся период
    expect(rateOnDate(ratePeriods, D("2026-06-30"))).toBe(800);
    expect(rateOnDate(ratePeriods, D("2026-07-01"))).toBe(900);
    expect(rateOnDate(ratePeriods, D("2026-12-31"))).toBe(900);
  });

  it("период с закрытым validTo перестаёт действовать после даты конца", () => {
    const periods: Period<number>[] = [
      { value: 800, validFrom: D("2026-01-01"), validTo: D("2026-06-30") },
      { value: 1000, validFrom: D("2026-07-01"), validTo: null },
    ];
    expect(valueOnDate(periods, D("2026-06-30"))).toBe(800);
    expect(valueOnDate(periods, D("2026-07-01"))).toBe(1000);
    expect(valueOnDate(periods, D("2025-12-31"))).toBeNull();
  });

  it("до первого периода — null (значение не задано)", () => {
    expect(rateOnDate(ratePeriods, D("2025-12-31"))).toBeNull();
  });

  it("тип оформления и роль в проекте — на дату", () => {
    const types: Period<string>[] = [
      { value: "Договор ГПХ", validFrom: D("2026-01-01"), validTo: D("2026-03-31") },
      { value: "Штат", validFrom: D("2026-04-01"), validTo: null },
    ];
    expect(employmentTypeOnDate(types, D("2026-02-01"))).toBe("Договор ГПХ");
    expect(employmentTypeOnDate(types, D("2026-04-01"))).toBe("Штат");

    const roles: Period<{ projectId: number; role: string }>[] = [
      { value: { projectId: 1, role: "Разработчик" }, validFrom: D("2026-01-01"), validTo: null },
    ];
    expect(projectRoleOnDate(roles, 1, D("2026-05-05"))).toBe("Разработчик");
    expect(projectRoleOnDate(roles, 2, D("2026-05-05"))).toBeNull(); // другой проект
  });

  it("приём/увольнение: работает на дату внутри периода, вне — нет", () => {
    const employments: Period<unknown>[] = [
      { value: null, validFrom: D("2026-02-01"), validTo: null },
    ];
    expect(isEmployedOnDate(employments, D("2026-01-31"))).toBe(false);
    expect(isEmployedOnDate(employments, D("2026-02-01"))).toBe(true);
  });
});