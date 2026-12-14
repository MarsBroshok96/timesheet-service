"use server";

// Задача #7: экшены согласования — права в сервисе (approval-service).

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/server/db";
import { currentUser } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import {
  approveEntry,
  bulkApprove,
  bulkReturn,
  returnEntry,
  submitEntry,
  submitWeek,
} from "@/server/approval-service";

const me = () => currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);

const revalidate = () => {
  revalidatePath("/cabinet");
  revalidatePath("/pm/team");
};

export async function submitEntryAction(entryId: number) {
  const user = await me();
  if (!user) return { ok: false as const, error: "Войдите в систему" };
  const r = await submitEntry(prisma, user, entryId);
  if (r.ok) revalidate();
  return r;
}

export async function submitWeekAction(monday: string) {
  const user = await me();
  if (!user) return { ok: false as const, error: "Войдите в систему" };
  const r = await submitWeek(prisma, user, monday);
  if (r.ok) revalidate();
  return r;
}

export async function approveEntryAction(entryId: number) {
  const user = await me();
  if (!user) return { ok: false as const, error: "Войдите в систему" };
  const r = await approveEntry(prisma, user, entryId);
  if (r.ok) revalidate();
  return r;
}

export async function returnEntryAction(entryId: number, reason: string) {
  const user = await me();
  if (!user) return { ok: false as const, error: "Войдите в систему" };
  const r = await returnEntry(prisma, user, entryId, reason);
  if (r.ok) revalidate();
  return r;
}

export async function bulkApproveAction(entryIds: number[]) {
  const user = await me();
  if (!user) return { ok: false as const, approved: 0, errors: ["Войдите в систему"] };
  const r = await bulkApprove(prisma, user, entryIds);
  if (r.ok) revalidate();
  return r;
}

export async function bulkReturnAction(entryIds: number[], reason: string) {
  const user = await me();
  if (!user) return { ok: false as const, returned: 0, errors: ["Войдите в систему"] };
  const r = await bulkReturn(prisma, user, entryIds, reason);
  if (r.ok) revalidate();
  return r;
}