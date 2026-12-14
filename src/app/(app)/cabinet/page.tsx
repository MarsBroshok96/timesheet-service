// Задача #6: личный кабинет = недельный табель. Выбор недели (?week=YYYY-MM-DD),
// свои и тех. проекты, суммы за день и неделю, массовый ввод, предупреждения.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/server/db";
import { currentUser, isAdmin } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import { mondayOf, timesheetWeek } from "@/server/timesheet-service";
import { CabinetTimesheet } from "@/components/cabinet-timesheet";

export default async function CabinetPage({
  searchParams,
}: {
  searchParams: { week?: string };
}) {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user) redirect("/login");
  if (isAdmin(user)) redirect("/admin/employees");

  const base = searchParams.week ? new Date(`${searchParams.week}T00:00:00Z`) : new Date();
  const monday = mondayOf(base);

  const sheet = await timesheetWeek(prisma, user.employeeId, monday);

  return (
    <CabinetTimesheet
      monday={monday.toISOString().slice(0, 10)}
      days={sheet.days}
      rows={sheet.rows.map((r) => ({
        projectId: r.projectId,
        name: r.name,
        isTechnical: r.isTechnical,
        cells: Object.fromEntries(
          Object.entries(r.cells).map(([d, c]) => [
            d,
            c
              ? {
                  hours: c.hours,
                  type: c.type,
                  status: c.status,
                  comment: c.comment,
                  entryId: c.entryId,
                  returnedReason: c.returnedReason,
                }
              : null,
          ]),
        ),
        weekTotal: r.weekTotal,
        daysOutOfAssignment: r.daysOutOfAssignment,
      }))}
      dayTotals={sheet.dayTotals}
      weekGrandTotal={sheet.weekGrandTotal}
    />
  );
}