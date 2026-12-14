// Задача #5 (US-30-2): административные операции — проекты, участники,
// ставки и зарплаты, календарь. Все права проверяются на сервере:
// операции проектов/ставок/календаря — только SYSTEM_ADMIN,
// назначение участников — администратор или РП проекта.

import type { PrismaClient } from "@prisma/client";
import type { SessionUser } from "./auth";
import { isAdmin, isProjectManager } from "./auth";

export type ActionResult = { ok: true } | { ok: false; error: string };

export const ensureAdmin = (actor: SessionUser | null): ActionResult =>
  isAdmin(actor) ? { ok: true } : { ok: false, error: "Доступ только администратору" };

/** РП проекта или админ. */
export const ensureProjectManager = async (
  db: PrismaClient,
  actor: SessionUser | null,
  projectId: number,
): Promise<ActionResult> =>
  (await isProjectManager(db, actor, projectId))
    ? { ok: true }
    : { ok: false, error: "Доступ только РП проекта или администратору" };

// ---------- ST-01: проекты ----------

export interface ProjectView {
  id: number;
  name: string;
  isTechnical: boolean;
  archived: boolean;
  role?: string; // роль участника в проекте (в списке сотрудника)
}

/**
 * Список проектов сотрудника на дату: тех. проекты (видны всем) + рабочие
 * проекты с действующим периодом участия. Вне срока назначения проекта нет.
 */
export const projectsForEmployee = async (
  db: PrismaClient,
  employeeId: number | null,
  on: Date = new Date(),
): Promise<ProjectView[]> => {
  const [technical, participations] = await Promise.all([
    db.project.findMany({ where: { isTechnical: true }, orderBy: { id: "asc" } }),
    employeeId
      ? db.projectParticipation.findMany({
          where: { employeeId, project: { isTechnical: false } },
          include: { project: true },
        })
      : Promise.resolve([]),
  ]);
  const own = participations
    .filter((p) => p.validFrom <= on && (p.validTo === null || on <= p.validTo))
    .map((p) => ({
      id: p.projectId,
      name: p.project.name,
      isTechnical: false,
      archived: p.project.archived,
      role: p.roleInProject,
    }));
  return [
    ...technical.map((p) => ({
      id: p.id,
      name: p.name,
      isTechnical: true,
      archived: p.archived,
    })),
    ...own,
  ];
};

export const createProject = async (
  db: PrismaClient,
  actor: SessionUser | null,
  input: { name: string; isTechnical?: boolean },
): Promise<ActionResult> => {
  const guard = ensureAdmin(actor);
  if (!guard.ok) return guard;
  if (!input.name.trim()) return { ok: false, error: "Название обязательно" };
  const exists = await db.project.findUnique({ where: { name: input.name } });
  if (exists) return { ok: false, error: "Проект с таким названием существует" };
  await db.project.create({ data: { name: input.name, isTechnical: input.isTechnical ?? false } });
  return { ok: true };
};

export const renameProject = async (
  db: PrismaClient,
  actor: SessionUser | null,
  input: { projectId: number; name: string },
): Promise<ActionResult> => {
  const guard = ensureAdmin(actor);
  if (!guard.ok) return guard;
  // Ревью п.5: пустое название и дубль — понятные отказы, не P2002.
  if (!input.name.trim()) return { ok: false, error: "Название проекта не может быть пустым" };
  const duplicate = await db.project.findUnique({ where: { name: input.name } });
  if (duplicate && duplicate.id !== input.projectId) {
    return { ok: false, error: "Проект с таким названием уже существует" };
  }
  await db.project.update({ where: { id: input.projectId }, data: { name: input.name } });
  return { ok: true };
};

/** Закрытие проекта (archived); удаление запрещено, пока есть списания. */
export const archiveProject = async (
  db: PrismaClient,
  actor: SessionUser | null,
  projectId: number,
): Promise<ActionResult> => {
  const guard = ensureAdmin(actor);
  if (!guard.ok) return guard;
  await db.project.update({ where: { id: projectId }, data: { archived: true } });
  return { ok: true };
};

/** Удаление проекта: со списаниями — отказ, пустой тех./рабочий — можно. */
export const deleteProject = async (
  db: PrismaClient,
  actor: SessionUser | null,
  projectId: number,
): Promise<ActionResult> => {
  const guard = ensureAdmin(actor);
  if (!guard.ok) return guard;
  const entries = await db.timeEntry.count({ where: { projectId } });
  if (entries > 0) {
    return { ok: false, error: "Проект с существующими списаниями удалить нельзя — только закрыть" };
  }
  await db.projectParticipation.deleteMany({ where: { projectId } });
  await db.project.delete({ where: { id: projectId } });
  return { ok: true };
};

// ---------- ST-02: участники ----------

/** Назначение участника с ролью и сроком начала/окончания (РП проекта или админ). */
export const assignParticipant = async (
  db: PrismaClient,
  actor: SessionUser | null,
  input: {
    projectId: number;
    employeeId: number;
    role: string;
    validFrom: Date;
    validTo?: Date | null; // срок окончания (null — бессрочно)
  },
): Promise<ActionResult> => {
  const guard = await ensureProjectManager(db, actor, input.projectId);
  if (!guard.ok) return guard;
  const employee = await db.employee.findUnique({ where: { id: input.employeeId } });
  if (!employee || !employee.active) return { ok: false, error: "Сотрудник не найден" };
  if (input.validTo && input.validTo < input.validFrom) {
    return { ok: false, error: "Срок окончания не может быть раньше начала" };
  }

  // Период с датой начала; пересечений с действующими не допускаем.
  const acting = await db.projectParticipation.findFirst({
    where: { employeeId: input.employeeId, projectId: input.projectId, validTo: null },
    orderBy: { validFrom: "desc" },
  });
  if (acting && input.validFrom <= acting.validFrom) {
    return { ok: false, error: "Дата начала должна быть позже действующего периода" };
  }
  if (acting) {
    await db.projectParticipation.update({
      where: { id: acting.id },
      data: { validTo: new Date(input.validFrom.getTime() - 1) },
    });
  }
  await db.projectParticipation.create({
    data: {
      employeeId: input.employeeId,
      projectId: input.projectId,
      roleInProject: input.role,
      validFrom: input.validFrom,
      validTo: input.validTo ?? null,
    },
  });
  return { ok: true };
};

/** Изменение роли = закрытие старого периода и новый период с новой роли. */
export const changeParticipantRole = async (
  db: PrismaClient,
  actor: SessionUser | null,
  input: {
    participationId: number;
    role: string;
    validFrom: Date;
    validTo?: Date | null; // срок окончания нового периода
  },
): Promise<ActionResult> => {
  const p = await db.projectParticipation.findUnique({ where: { id: input.participationId } });
  if (!p) return { ok: false, error: "Назначение не найдено" };
  const guard = await ensureProjectManager(db, actor, p.projectId);
  if (!guard.ok) return guard;
  if (p.validTo !== null) return { ok: false, error: "Период уже закрыт" };
  if (input.validTo && input.validTo < input.validFrom) {
    return { ok: false, error: "Срок окончания не может быть раньше начала" };
  }
  await db.projectParticipation.update({
    where: { id: p.id },
    data: { validTo: new Date(input.validFrom.getTime() - 1) },
  });
  await db.projectParticipation.create({
    data: {
      employeeId: p.employeeId,
      projectId: p.projectId,
      roleInProject: input.role,
      validFrom: input.validFrom,
      validTo: input.validTo ?? null,
    },
  });
  return { ok: true };
};

// ---------- ST-03: ставка и зарплата (история периодов) ----------

/** Список периодов ставки/зарплаты (админ). */
export const ratePeriods = async (db: PrismaClient, employeeId: number) =>
  db.employeeRatePeriod.findMany({
    where: { employeeId },
    orderBy: { validFrom: "asc" },
  });

export const salaryPeriods = async (db: PrismaClient, employeeId: number) =>
  db.employeeSalaryPeriod.findMany({
    where: { employeeId },
    orderBy: { validFrom: "asc" },
  });

/**
 * Добавление периода с датой начала: действующий период закрывается днём
 * раньше. Пересечение невозможно: новая дата должна быть позже начала
 * действующего периода.
 */
export const addRatePeriod = async (
  db: PrismaClient,
  actor: SessionUser | null,
  input: { employeeId: number; rate: number; validFrom: Date },
): Promise<ActionResult> => {
  const guard = ensureAdmin(actor);
  if (!guard.ok) return guard;
  if (input.rate <= 0) return { ok: false, error: "Ставка должна быть положительной" };

  const acting = await db.employeeRatePeriod.findFirst({
    where: { employeeId: input.employeeId, validTo: null },
    orderBy: { validFrom: "desc" },
  });
  if (acting && input.validFrom <= acting.validFrom) {
    return { ok: false, error: "Периоды пересекаются: дата должна быть позже начала действующего" };
  }
  if (acting) {
    await db.employeeRatePeriod.update({
      where: { id: acting.id },
      data: { validTo: new Date(input.validFrom.getTime() - 1) },
    });
  }
  await db.employeeRatePeriod.create({
    data: { employeeId: input.employeeId, rate: input.rate, validFrom: input.validFrom },
  });
  return { ok: true };
};

export const addSalaryPeriod = async (
  db: PrismaClient,
  actor: SessionUser | null,
  input: { employeeId: number; monthlySalary: number; validFrom: Date },
): Promise<ActionResult> => {
  const guard = ensureAdmin(actor);
  if (!guard.ok) return guard;
  if (input.monthlySalary <= 0) return { ok: false, error: "Зарплата должна быть положительной" };

  const acting = await db.employeeSalaryPeriod.findFirst({
    where: { employeeId: input.employeeId, validTo: null },
    orderBy: { validFrom: "desc" },
  });
  if (acting && input.validFrom <= acting.validFrom) {
    return { ok: false, error: "Периоды пересекаются: дата должна быть позже начала действующего" };
  }
  if (acting) {
    await db.employeeSalaryPeriod.update({
      where: { id: acting.id },
      data: { validTo: new Date(input.validFrom.getTime() - 1) },
    });
  }
  await db.employeeSalaryPeriod.create({
    data: { employeeId: input.employeeId, monthlySalary: input.monthlySalary, validFrom: input.validFrom },
  });
  return { ok: true };
};

// ---------- ST-04: календарь ----------

/** Месяц календаря для экрана (все дни, типы, нормы). */
export const calendarMonth = async (db: PrismaClient, year: number, month: number) => {
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const rows = [];
  for (let d = 1; d <= days; d++) {
    const date = new Date(Date.UTC(year, month - 1, d));
    const day = await db.calendarDay.findUnique({ where: { date } });
    rows.push(day ?? { date, kind: null, normHours: null });
  }
  return rows;
};

/** Ручная правка дня: сохраняется и сразу влияет на расчёт нормы. */
export const updateCalendarDay = async (
  db: PrismaClient,
  actor: SessionUser | null,
  input: {
    date: Date;
    kind: "WORKDAY" | "SHORTENED" | "WEEKEND" | "HOLIDAY";
    normHours: number;
  },
): Promise<ActionResult> => {
  const guard = ensureAdmin(actor);
  if (!guard.ok) return guard;
  if (input.normHours < 0 || input.normHours > 24) {
    return { ok: false, error: "Норма часов — от 0 до 24" };
  }
  await db.calendarDay.upsert({
    where: { date: input.date },
    update: { kind: input.kind, normHours: input.normHours },
    create: { date: input.date, kind: input.kind, normHours: input.normHours },
  });
  return { ok: true };
};