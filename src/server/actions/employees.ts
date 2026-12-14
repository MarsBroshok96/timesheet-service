"use server";

// ST-02/ST-03: экшены справочника — тонкая обёртка над сервисом.
// Права проверяются на сервере на каждый запрос: только SYSTEM_ADMIN.
// Сотрудник, открывший адрес напрямую, получает отказ, а не данные.

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/server/db";
import { currentUser, isAdmin } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import {
  createEmployee as serviceCreate,
  dismissEmployee as serviceDismiss,
  updateEmployee as serviceUpdate,
  type ActionResult,
} from "@/server/employee-service";

const guardAdmin = async (): Promise<ActionResult> => {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!isAdmin(user)) return { ok: false, error: "Доступ только администратору" };
  return { ok: true };
};

const finish = (result: ActionResult): ActionResult => {
  if (result.ok) revalidatePath("/admin/employees");
  return result;
};

export async function createEmployee(input: Parameters<typeof serviceCreate>[1]) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard;
  return finish(await serviceCreate(prisma, input));
}

export async function updateEmployee(input: Parameters<typeof serviceUpdate>[1]) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard;
  return finish(await serviceUpdate(prisma, input));
}

export async function dismissEmployee(input: Parameters<typeof serviceDismiss>[1]) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard;
  return finish(await serviceDismiss(prisma, input));
}