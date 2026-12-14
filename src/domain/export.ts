// ST-05: формирование строк выгрузки за месяц.
// EPIC #30, решение 8: полная ширина месяца (все дни, включая дни без списаний),
// колонка «Тип списания» (часы / переработки / отпуск / больничный / простой /
// неполная ставка — по тех. проектам), ставка, роль и тип оформления —
// по состоянию на каждый день; строки разделяются по периодам ставки и роли.

export interface ExportEntry {
  employeeId: number;
  projectId: number;
  date: Date;
  type: "HOURS" | "OVERTIME";
  hours: number;
}

export interface ExportEmployee {
  id: number;
  fullName: string;
}

export interface ExportProject {
  id: number;
  name: string;
  isTechnical: boolean;
}

export interface ExportMonthInput {
  year: number;
  month: number; // 1–12
  employees: ExportEmployee[];
  projects: ExportProject[];
  entries: ExportEntry[]; // списания за месяц
  /** Ставка (доля ставки) сотрудника на дату. */
  rateOn: (employeeId: number, date: Date) => number | null;
  /** Роль сотрудника в проекте на дату. */
  roleOn: (employeeId: number, projectId: number, date: Date) => string | null;
  /** Тип оформления сотрудника на дату. */
  employmentTypeOn: (employeeId: number, date: Date) => string | null;
}

export const daysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

export const monthDates = (year: number, month: number): Date[] => {
  const days = daysInMonth(year, month);
  return Array.from({ length: days }, (_, i) => new Date(Date.UTC(year, month - 1, i + 1)));
};

/** Тип списания: тех. проект даёт своё имя (отпуск, больничный, …), иначе часы/переработки. */
export const writeOffType = (project: ExportProject, type: "HOURS" | "OVERTIME"): string => {
  if (project.isTechnical) return project.name.toLowerCase();
  return type === "OVERTIME" ? "переработки" : "часы";
};

export interface ExportRow {
  employee: string;
  employmentType: string | null;
  rate: number | null;
  role: string | null;
  project: string;
  writeOffType: string;
  /** Часы по дням месяца, полная ширина; null — списания в этот день нет. */
  days: (number | null)[];
}

/**
 * Строки выгрузки за месяц. Ключ строки: сотрудник + проект + тип списания +
 * ставка + роль + тип оформления НА ДАТУ списания — поэтому смена ставки/роли
 * внутри месяца даёт отдельные строки (разделение по периодам).
 */
export const buildExportRows = (input: ExportMonthInput): ExportRow[] => {
  const dates = monthDates(input.year, input.month);
  const employeeById = new Map(input.employees.map((e) => [e.id, e]));
  const projectById = new Map(input.projects.map((p) => [p.id, p]));

  interface Key {
    employeeId: number;
    projectId: number;
    type: "HOURS" | "OVERTIME";
    rate: number | null;
    role: string | null;
    employmentType: string | null;
  }
  const rows = new Map<string, { key: Key; days: (number | null)[] }>();

  for (const entry of input.entries) {
    const project = projectById.get(entry.projectId);
    const employee = employeeById.get(entry.employeeId);
    if (!project || !employee) continue;
    // Списание не из этого месяца игнорируем (даты месячной выгрузки).
    if (
      entry.date.getUTCFullYear() !== input.year ||
      entry.date.getUTCMonth() !== input.month - 1
    ) {
      continue;
    }

    const key: Key = {
      employeeId: entry.employeeId,
      projectId: entry.projectId,
      type: entry.type,
      rate: input.rateOn(entry.employeeId, entry.date),
      role: input.roleOn(entry.employeeId, entry.projectId, entry.date),
      employmentType: input.employmentTypeOn(entry.employeeId, entry.date),
    };
    const keyStr = JSON.stringify(key);
    let row = rows.get(keyStr);
    if (!row) {
      row = { key, days: dates.map(() => null) };
      rows.set(keyStr, row);
    }
    const dayIndex = entry.date.getUTCDate() - 1;
    row.days[dayIndex] = (row.days[dayIndex] ?? 0) + entry.hours;
  }

  return [...rows.values()].map(({ key, days }) => {
    const employee = employeeById.get(key.employeeId)!;
    const project = projectById.get(key.projectId)!;
    return {
      employee: employee.fullName,
      employmentType: key.employmentType,
      rate: key.rate,
      role: key.role,
      project: project.name,
      writeOffType: writeOffType(project, key.type),
      days,
    };
  });
};