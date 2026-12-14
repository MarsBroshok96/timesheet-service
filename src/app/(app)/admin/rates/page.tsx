// ST-03: ставки и зарплаты (история периодов) — только админ.
// Сотруднику эти экраны недоступны (middleware + проверка в сервисе).

import { cookies } from "next/headers";
import { Denied } from "@/components/app-shell";
import { prisma } from "@/server/db";
import { currentUser, isAdmin } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import { RatesTable } from "./rates-table";

export default async function AdminRatesPage() {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user || !isAdmin(user)) return <Denied text="Доступ только администратору" />;

  const employees = await prisma.employee.findMany({
    where: { active: true },
    include: {
      ratePeriods: { orderBy: { validFrom: "asc" } },
      salaryPeriods: { orderBy: { validFrom: "asc" } },
    },
    orderBy: { id: "asc" },
  });
  const rows = employees.map((e) => ({
    key: e.id,
    id: e.id,
    fullName: e.fullName,
    position: e.position,
    ratePeriods: e.ratePeriods.map((p) => ({
      from: p.validFrom.toISOString().slice(0, 10),
      to: p.validTo?.toISOString().slice(0, 10) ?? null,
      rate: p.rate,
    })),
    salaryPeriods: e.salaryPeriods.map((p) => ({
      from: p.validFrom.toISOString().slice(0, 10),
      to: p.validTo?.toISOString().slice(0, 10) ?? null,
      salary: p.monthlySalary,
    })),
  }));

  return <RatesTable rows={rows} />;
}