"use server";

// Задача #5: экшены административных экранов. Права — в сервисе
// (admin-service): проекты/ставки/календарь — только админ,
// участники — РП проекта или админ.

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/server/db";
import { currentUser } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import {
  addRatePeriod,
  addSalaryPeriod,
  archiveProject,
  assignParticipant,
  changeParticipantRole,
  createProject,
  deleteProject,
  renameProject,
  updateCalendarDay,
} from "@/server/admin-service";

const me = () => currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);

export async function createProjectAction(input: Parameters<typeof createProject>[2]) {
  const r = await createProject(prisma, await me(), input);
  if (r.ok) revalidatePath("/admin/projects");
  return r;
}

export async function renameProjectAction(input: Parameters<typeof renameProject>[2]) {
  const r = await renameProject(prisma, await me(), input);
  if (r.ok) revalidatePath("/admin/projects");
  return r;
}

export async function archiveProjectAction(projectId: number) {
  const r = await archiveProject(prisma, await me(), projectId);
  if (r.ok) revalidatePath("/admin/projects");
  return r;
}

export async function deleteProjectAction(projectId: number) {
  const r = await deleteProject(prisma, await me(), projectId);
  if (r.ok) revalidatePath("/admin/projects");
  return r;
}

export async function assignParticipantAction(
  input: Parameters<typeof assignParticipant>[2],
) {
  const r = await assignParticipant(prisma, await me(), input);
  if (r.ok) {
    revalidatePath("/admin/projects");
    revalidatePath("/pm");
  }
  return r;
}

export async function changeParticipantRoleAction(
  input: Parameters<typeof changeParticipantRole>[2],
) {
  const r = await changeParticipantRole(prisma, await me(), input);
  if (r.ok) {
    revalidatePath("/admin/projects");
    revalidatePath("/pm");
  }
  return r;
}

export async function addRatePeriodAction(input: Parameters<typeof addRatePeriod>[2]) {
  const r = await addRatePeriod(prisma, await me(), input);
  if (r.ok) revalidatePath("/admin/rates");
  return r;
}

export async function addSalaryPeriodAction(input: Parameters<typeof addSalaryPeriod>[2]) {
  const r = await addSalaryPeriod(prisma, await me(), input);
  if (r.ok) revalidatePath("/admin/rates");
  return r;
}

export async function updateCalendarDayAction(input: Parameters<typeof updateCalendarDay>[2]) {
  const r = await updateCalendarDay(prisma, await me(), input);
  if (r.ok) revalidatePath("/admin/calendar");
  return r;
}