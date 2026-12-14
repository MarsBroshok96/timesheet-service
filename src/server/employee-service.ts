// ST-03: справочник сотрудников — сервис (без HTTP/cookie, тестируется напрямую).
// Права проверяет вызывающий: все операции доступны только администратору.

import type { PrismaClient } from "@prisma/client";
import { hashPassword } from "./auth";

export type ActionResult = { ok: true } | { ok: false; error: string };

export const createEmployee = async (
  db: PrismaClient,
  input: {
    fullName: string;
    position: string;
    login: string;
    password: string;
    employmentTypeId: number;
    hiredAt: Date;
  },
): Promise<ActionResult> => {
  if (!input.fullName.trim() || !input.login.trim() || !input.password) {
    return { ok: false, error: "Заполните ФИО, логин и пароль" };
  }
  const exists = await db.user.findUnique({ where: { login: input.login } });
  if (exists) return { ok: false, error: "Логин занят" };

  const employee = await db.employee.create({
    data: { fullName: input.fullName, position: input.position },
  });
  await db.user.create({
    data: {
      login: input.login,
      passwordHash: hashPassword(input.password),
      role: "EMPLOYEE",
      employeeId: employee.id,
    },
  });
  // Дата приёма и тип трудоустройства — первый период истории.
  await db.employeeEmploymentPeriod.create({
    data: {
      employeeId: employee.id,
      employmentTypeId: input.employmentTypeId,
      validFrom: input.hiredAt,
    },
  });
  return { ok: true };
};

export const updateEmployee = async (
  db: PrismaClient,
  input: {
    employeeId: number;
    fullName?: string;
    position?: string;
    /** Смена типа трудоустройства: с какой даты действует новый тип. */
    employmentTypeId?: number;
    employmentFrom?: Date;
    /** Новый пароль (Д6): пусто — не менять. */
    password?: string;
  },
): Promise<ActionResult> => {
  const employee = await db.employee.findUnique({ where: { id: input.employeeId } });
  if (!employee) return { ok: false, error: "Сотрудник не найден" };
  if (input.password !== undefined && input.password.length < 1) {
    return { ok: false, error: "Пароль не может быть пустым" };
  }
  if (input.password) {
    await db.user.updateMany({
      where: { employeeId: employee.id },
      data: { passwordHash: hashPassword(input.password) },
    });
  }

  await db.employee.update({
    where: { id: employee.id },
    data: {
      ...(input.fullName ? { fullName: input.fullName } : {}),
      ...(input.position ? { position: input.position } : {}),
    },
  });

  if (input.employmentTypeId !== undefined && input.employmentFrom) {
    // Уволенному (active=false) новый период не открываем — иначе вход
    // «оживал» бы по правилу периодов (приёмка п.4).
    if (!employee.active) {
      return { ok: false, error: "Уволенному сотруднику нельзя менять тип трудоустройства" };
    }
    // История: закрыть текущий период днём перед новым, открыть новый.
    const current = await db.employeeEmploymentPeriod.findFirst({
      where: { employeeId: employee.id, validTo: null },
      orderBy: { validFrom: "desc" },
    });
    if (current) {
      await db.employeeEmploymentPeriod.update({
        where: { id: current.id },
        data: { validTo: new Date(input.employmentFrom.getTime() - 1) },
      });
    }
    await db.employeeEmploymentPeriod.create({
      data: {
        employeeId: employee.id,
        employmentTypeId: input.employmentTypeId,
        validFrom: input.employmentFrom,
      },
    });
  }

  return { ok: true };
};

/** Увольнение: дата закрывает период работы, active=false — вход закрыт. */
export const dismissEmployee = async (
  db: PrismaClient,
  input: { employeeId: number; dismissedAt: Date },
): Promise<ActionResult> => {
  const employee = await db.employee.findUnique({
    where: { id: input.employeeId },
    include: { employmentPeriods: true },
  });
  if (!employee) return { ok: false, error: "Сотрудник не найден" };

  // Ревью п.6: дата увольнения не может быть раньше даты приёма.
  const earliestHire = employee.employmentPeriods
    .map((p) => p.validFrom)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  if (earliestHire && input.dismissedAt < earliestHire) {
    return { ok: false, error: "Дата увольнения не может быть раньше даты приёма" };
  }

  const current = employee.employmentPeriods
    .filter((p) => p.validTo === null || input.dismissedAt <= p.validTo)
    .sort((a, b) => a.validFrom.getTime() - b.validFrom.getTime())
    .at(-1);
  if (current) {
    await db.employeeEmploymentPeriod.update({
      where: { id: current.id },
      data: { validTo: input.dismissedAt },
    });
  }
  await db.employee.update({ where: { id: employee.id }, data: { active: false } });
  return { ok: true };
};