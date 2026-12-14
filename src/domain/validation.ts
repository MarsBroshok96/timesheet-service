// ST-01/ST-02: валидация записи списания и предупреждение о расхождении.
// EPIC #30, решения 5–6: тех. проекты доступны каждому сотруднику и списания
// по ним не требуют согласования переработки; в рабочий день переработка
// не фиксируется; в нерабочий день списание — только переработка с комментарием.

import type { CalendarDayKind } from "./constants";

export interface CalendarDayInfo {
  kind: CalendarDayKind;
  normHours: number; // норма по производственному календарю (8/7/0)
}

/** Период участия сотрудника в проекте (роль здесь не важна). */
export interface ProjectAccessPeriod {
  projectId: number;
  validFrom: Date;
  validTo: Date | null;
}

/** Период приёма/увольнения. */
export interface EmploymentPeriod {
  validFrom: Date;
  validTo: Date | null;
}

export interface TimeEntryDraft {
  employeeId: number;
  projectId: number;
  date: Date;
  type: "HOURS" | "OVERTIME";
  hours: number;
  comment?: string | null;
}

export type ValidationCode =
  | "PROJECT_NOT_AVAILABLE" // проект не доступен сотруднику на дату
  | "OUT_OF_EMPLOYMENT" // дата вне периода приёма/увольнения
  | "HOURS_NEGATIVE"
  | "HOURS_STEP" // шаг не 0,5
  | "HOURS_TOO_LARGE" // больше 24 часов в сутки
  | "HOURS_ON_NONWORKING" // часы в нерабочий день
  | "OVERTIME_ON_WORKDAY" // переработка в рабочий день
  | "OVERTIME_WITHOUT_COMMENT"; // переработка в нерабочий день без комментария

const covers = (p: { validFrom: Date; validTo: Date | null }, date: Date): boolean =>
  p.validFrom <= date && (p.validTo === null || date <= p.validTo);

const isWorking = (kind: CalendarDayKind) => kind === "WORKDAY" || kind === "SHORTENED";

export interface ValidationResult {
  /** Ошибки: запись отклоняется. */
  issues: ValidationCode[];
  /** ST-02: расхождение с нормой календаря — предупреждение, нужно ручное подтверждение. */
  needsConfirmation: boolean;
  expectedHours: number | null; // норма дня × ставка, в часах (для предупреждения)
}

export const validateTimeEntry = (input: {
  entry: TimeEntryDraft;
  day: CalendarDayInfo;
  /** Тех. проекты (отпуск, больничный, простой, неполная ставка) — доступны каждому. */
  technicalProjectIds: readonly number[];
  participations: ProjectAccessPeriod[];
  employments: EmploymentPeriod[];
  /** Ставка на дату (доля ставки: 1 — полная); null — не задана. */
  rate: number | null;
}): ValidationResult => {
  const { entry, day } = input;
  const issues: ValidationCode[] = [];
  const working = isWorking(day.kind);

  // Проект доступен: личный период участия или общесистемный тех. проект.
  const available =
    input.technicalProjectIds.includes(entry.projectId) ||
    input.participations.some((p) => p.projectId === entry.projectId && covers(p, entry.date));
  if (!available) issues.push("PROJECT_NOT_AVAILABLE");

  // Дата в пределах приёма и увольнения.
  if (!input.employments.some((p) => covers(p, entry.date))) issues.push("OUT_OF_EMPLOYMENT");

  // Часы: ≥ 0, шаг 0,5, ≤ 24.
  if (entry.hours < 0) issues.push("HOURS_NEGATIVE");
  if (entry.hours % 0.5 !== 0) issues.push("HOURS_STEP");
  if (entry.hours > 24) issues.push("HOURS_TOO_LARGE");

  // Тип дня.
  if (working) {
    if (entry.type === "OVERTIME") issues.push("OVERTIME_ON_WORKDAY");
  } else {
    // Выходной/праздничный: только переработка, только с комментарием.
    if (entry.type === "HOURS") issues.push("HOURS_ON_NONWORKING");
    if (entry.type === "OVERTIME" && (!entry.comment || entry.comment.trim() === "")) {
      issues.push("OVERTIME_WITHOUT_COMMENT");
    }
  }

  // ST-02: в рабочий день сумма часов != нормы дня × ставка — подтверждение.
  const expectedHours =
    working && input.rate !== null ? day.normHours * input.rate : null;
  const needsConfirmation =
    entry.type === "HOURS" &&
    expectedHours !== null &&
    entry.hours !== expectedHours &&
    issues.length === 0; // ошибки подавляют предупреждение

  return { issues, needsConfirmation, expectedHours };
};