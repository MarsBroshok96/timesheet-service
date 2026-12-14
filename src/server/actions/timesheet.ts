"use server";

// Задача #6: экшены табеля — тонкая обёртка над сервисом (права — в сервисе).

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/server/db";
import { currentUser } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import { bulkFill, setHours } from "@/server/timesheet-service";

const me = () => currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);

export async function setHoursAction(input: Parameters<typeof setHours>[2]) {
  const user = await me();
  if (!user) return { ok: false as const, kind: "ERROR" as const, error: "Войдите в систему" };
  const r = await setHours(prisma, user, input);
  if (r.ok) revalidatePath("/cabinet");
  return r;
}

export async function bulkFillAction(input: Parameters<typeof bulkFill>[2]) {
  const user = await me();
  if (!user) return { ok: false as const, error: "Войдите в систему" };
  const r = await bulkFill(prisma, user, input);
  if (r.ok) revalidatePath("/cabinet");
  return r;
}