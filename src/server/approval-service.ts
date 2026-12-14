// Задача #7 (US-30-4): согласование списаний.
// Отправка — автор записи (сотрудник): черновик → на согласовании.
// Согласование / возврат — РП проекта записи или администратор.
// Статусная модель и фиксация кто/когда — src/domain/statuses.ts.

import type { PrismaClient } from "@prisma/client";
import type { SessionUser } from "./auth";
import { isAdmin, isProjectManager } from "./auth";
import { applyDecision } from "../domain/statuses";
import type { TimeEntryStatus } from "../domain/constants";
import { mondayOf, weekDates } from "./timesheet-service";

export type Result = { ok: true } | { ok: false; error: string };

const ymd = (d: Date): string => d.toISOString().slice(0, 10);

const entryOf = (db: PrismaClient, entryId: number) =>
  db.timeEntry.findUnique({ where: { id: entryId } });

/** Автор записи — сам сотрудник. */
const owns = (entry: { employeeId: number }, actor: SessionUser): boolean =>
  actor.employeeId === entry.employeeId;

/** РП проекта записи или админ. */
const canDecide = async (db: PrismaClient, actor: SessionUser, projectId: number): Promise<boolean> =>
  isAdmin(actor) || (await isProjectManager(db, actor, projectId));

// ---------- ST-01: отправка сотрудником ----------

/** Отправка одной записи: черновик/возвращённая → на согласовании. */
export const submitEntry = async (
  db: PrismaClient,
  actor: SessionUser,
  entryId: number,
): Promise<Result> => {
  const entry = await entryOf(db, entryId);
  if (!entry || !owns(entry, actor)) return { ok: false, error: "Это не ваша запись" };
  const decision = applyDecision(entry.status as TimeEntryStatus, "SUBMIT", {
    byUserId: actor.id,
    at: new Date(),
  });
  if (!decision) return { ok: false, error: `Из статуса ${entry.status} отправить нельзя` };
  // Ревью п.3: причина прошлого возврата очищается и при отправке одной
  // записи — как в массовой отправке.
  await db.timeEntry.update({
    where: { id: entry.id },
    data: { status: decision.status, returnedReason: null },
  });
  return { ok: true };
};

/** Массовая отправка: все черновики и возвращённые записи недели автора. */
export const submitWeek = async (
  db: PrismaClient,
  actor: SessionUser,
  monday: string,
): Promise<Result & { submitted?: number }> => {
  if (actor.employeeId === null) return { ok: false, error: "Нет профиля сотрудника" };
  const dates = weekDates(new Date(`${monday}T00:00:00Z`));
  const entries = await db.timeEntry.findMany({
    where: {
      employeeId: actor.employeeId,
      date: { gte: dates[0], lte: dates[6] },
      status: { in: ["DRAFT", "RETURNED"] },
    },
  });
  for (const e of entries) {
    await db.timeEntry.update({ where: { id: e.id }, data: { status: "PENDING", returnedReason: null } });
  }
  return { ok: true, submitted: entries.length };
};

// ---------- ST-02: табель команды РП ----------

export interface TeamEntry {
  entryId: number;
  employee: string;
  employeeId: number;
  project: string;
  projectId: number;
  date: string;
  type: string;
  hours: number;
  comment: string | null;
  status: string;
  returnedReason: string | null;
}

/** Проекты, где actor — РП на дату (админу доступны все). */
export const managedProjects = async (db: PrismaClient, actor: SessionUser, on: Date) => {
  if (isAdmin(actor)) return db.project.findMany({ where: { archived: false }, orderBy: { id: "asc" } });
  if (actor.employeeId === null) return [];
  const parts = await db.projectParticipation.findMany({
    where: { employeeId: actor.employeeId, roleInProject: "РП" },
    include: { project: true },
  });
  return parts
    .filter((p) => p.validFrom <= on && (p.validTo === null || on <= p.validTo))
    .map((p) => p.project);
};

/** Табель команды РП: записи участников его проектов (или всех — админу). */
export const teamTimesheet = async (
  db: PrismaClient,
  actor: SessionUser,
  input: { monday: string; projectId?: number; status?: string },
): Promise<TeamEntry[]> => {
  const dates = weekDates(new Date(`${input.monday}T00:00:00Z`));
  const projects = await managedProjects(db, actor, new Date());
  const projectIds = projects.map((p) => p.id);
  if (projectIds.length === 0) return [];
  // Фильтр по чужому проекту — пустой результат, а не весь список.
  if (input.projectId !== undefined && !projectIds.includes(input.projectId)) return [];

  // Приёмка п.3: РП видит и записи своей команды по тех. проектам.
  const weekStart = dates[0];
  const weekEnd = dates[6];
  const teamParts = await db.projectParticipation.findMany({
    where: { projectId: { in: projectIds } },
  });
  const teamEmployeeIds = [
    ...new Set(
      teamParts
        .filter((p) => p.validFrom <= weekEnd && (p.validTo === null || weekStart <= p.validTo))
        .map((p) => p.employeeId),
    ),
  ];
  const techProjectIds = (
    await db.project.findMany({ where: { isTechnical: true }, select: { id: true } })
  ).map((p) => p.id);

  const entries = await db.timeEntry.findMany({
    where: {
      date: { gte: dates[0], lte: dates[6] },
      ...(input.status ? { status: input.status } : {}),
      ...(input.projectId
        ? { projectId: input.projectId }
        : {
            OR: [
              { projectId: { in: projectIds } },
              // тех. проекты — записи только своей команды
              { projectId: { in: techProjectIds }, employeeId: { in: teamEmployeeIds } },
            ],
          }),
    },
    include: { employee: true, project: true },
    orderBy: [{ date: "asc" }, { employeeId: "asc" }],
  });

  return entries.map((e) => ({
    entryId: e.id,
    employee: e.employee.fullName,
    employeeId: e.employeeId,
    project: e.project.name,
    projectId: e.projectId,
    date: ymd(e.date),
    type: e.type,
    hours: e.hours,
    comment: e.comment, // комментарий к переработке виден РП
    status: e.status,
    returnedReason: e.returnedReason,
  }));
};

// ---------- ST-03: согласование и возврат ----------

/** РП любого проекта, в котором сотрудник состоит на дату записи (приёмка п.3). */
const isPmOfEmployeeOn = async (
  db: PrismaClient,
  actor: SessionUser,
  employeeId: number,
  on: Date,
): Promise<boolean> => {
  if (actor.employeeId === null) return false;
  const pmParts = await db.projectParticipation.findMany({
    where: { employeeId: actor.employeeId, roleInProject: "РП" },
  });
  const pmProjects = pmParts
    .filter((p) => p.validFrom <= on && (p.validTo === null || on <= p.validTo))
    .map((p) => p.projectId);
  if (pmProjects.length === 0) return false;
  const empParts = await db.projectParticipation.findMany({
    where: { employeeId, projectId: { in: pmProjects } },
  });
  return empParts.some((p) => p.validFrom <= on && (p.validTo === null || on <= p.validTo));
};

const decide = async (
  db: PrismaClient,
  actor: SessionUser,
  entryId: number,
  action: "APPROVE" | "RETURN",
  reason?: string,
): Promise<Result> => {
  const entry = await entryOf(db, entryId);
  if (!entry) return { ok: false, error: "Запись не найдена" };
  // Согласовывает: админ, РП проекта записи или РП любого проекта,
  // где автор записи состоит на дату (включая тех. проекты — приёмка п.3).
  const allowed =
    isAdmin(actor) ||
    (await isProjectManager(db, actor, entry.projectId)) ||
    (await isPmOfEmployeeOn(db, actor, entry.employeeId, entry.date));
  if (!allowed) {
    return { ok: false, error: "Согласовывать может только РП проекта или администратор" };
  }
  const decision = applyDecision(entry.status as TimeEntryStatus, action, {
    byUserId: actor.id,
    at: new Date(),
    reason,
  });
  if (!decision) return { ok: false, error: `Из статуса ${entry.status} это действие недоступно` };
  await db.timeEntry.update({
    where: { id: entry.id },
    data: {
      status: decision.status,
      decidedAt: decision.decidedAt,
      decidedByUserId: decision.decidedByUserId,
      ...(decision.returnedReason !== null ? { returnedReason: decision.returnedReason } : {}),
    },
  });
  return { ok: true };
};

export const approveEntry = (db: PrismaClient, actor: SessionUser, entryId: number) =>
  decide(db, actor, entryId, "APPROVE");

/** Возврат с причиной: запись — черновик с причиной, видной сотруднику. */
export const returnEntry = (
  db: PrismaClient,
  actor: SessionUser,
  entryId: number,
  reason: string,
) => decide(db, actor, entryId, "RETURN", reason);

/** Массовое согласование выбранных записей. */
export const bulkApprove = async (
  db: PrismaClient,
  actor: SessionUser,
  entryIds: number[],
): Promise<{ ok: boolean; approved: number; errors: string[] }> => {
  let approved = 0;
  const errors: string[] = [];
  for (const id of entryIds) {
    const r = await decide(db, actor, id, "APPROVE");
    if (r.ok) approved++;
    else errors.push(`#${id}: ${r.error}`);
  }
  return { ok: errors.length === 0, approved, errors };
};

/** Массовый возврат с причиной. */
export const bulkReturn = async (
  db: PrismaClient,
  actor: SessionUser,
  entryIds: number[],
  reason: string,
): Promise<{ ok: boolean; returned: number; errors: string[] }> => {
  let returned = 0;
  const errors: string[] = [];
  for (const id of entryIds) {
    const r = await decide(db, actor, id, "RETURN", reason);
    if (r.ok) returned++;
    else errors.push(`#${id}: ${r.error}`);
  }
  return { ok: errors.length === 0, returned, errors };
};

/** Утилита для UI: понедельник недели. */
export { mondayOf };