// ST-02/ST-03: справочник сотрудников. Зона администратора:
// не-администратор получает отказ (403), а не данные.
// Ставка и зарплата — в периодических таблицах и сюда не тянутся.

import { cookies } from "next/headers";
import { Denied } from "@/components/app-shell";
import { prisma } from "@/server/db";
import { currentUser, isAdmin } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session";
import { EmployeesTable } from "./employees-table";

export default async function AdminEmployeesPage() {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user) return <Denied text="Сессия не найдена — войдите заново" />;
  // Сотрудник, открывший адрес администратора напрямую: отказ, а не данные.
  if (!isAdmin(user)) return <Denied text="Доступ только администратору" />;

  const employees = await prisma.employee.findMany({
    include: {
      employmentPeriods: { include: { employmentType: true }, orderBy: { validFrom: "desc" } },
      user: { select: { login: true } },
    },
    orderBy: { id: "asc" },
  });
  const types = await prisma.employmentType.findMany({ orderBy: { id: "asc" } });

  const rows = employees.map((e) => {
    const current = e.employmentPeriods.find((p) => p.validTo === null) ?? e.employmentPeriods[0];
    return {
      key: e.id,
      id: e.id,
      fullName: e.fullName,
      position: e.position,
      login: e.user?.login ?? "—",
      active: e.active,
      hiredAt: current?.validFrom ?? null,
      dismissedAt: current?.validTo ?? null,
      employmentType: current?.employmentType.title ?? "—",
      employmentTypeId: current?.employmentTypeId ?? null,
    };
  });

  return <EmployeesTable rows={rows} types={types.map((t) => ({ id: t.id, title: t.title }))} />;
}