// ST-04: производственный календарь — месяц с типами дней, правка дня
// (админ). Ручная правка сразу влияет на расчёт нормы (сервис считает
// норму из CalendarDay).

import { cookies } from "next/headers";
import { Denied } from "@/components/app-shell";
import { prisma } from "@/server/db";
import { currentUser, isAdmin } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import { calendarMonth } from "@/server/admin-service";
import { CalendarTable } from "./calendar-table";

export default async function AdminCalendarPage({
  searchParams,
}: {
  searchParams: { year?: string; month?: string };
}) {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user || !isAdmin(user)) return <Denied text="Доступ только администратору" />;

  const now = new Date();
  const year = Number(searchParams.year ?? now.getUTCFullYear());
  const month = Number(searchParams.month ?? now.getUTCMonth() + 1);
  const rows = await calendarMonth(prisma, year, month);

  return (
    <CalendarTable
      year={year}
      month={month}
      rows={rows.map((r) => ({
        date: r.date.toISOString().slice(0, 10),
        kind: r.kind ?? null,
        normHours: r.normHours ?? null,
      }))}
    />
  );
}