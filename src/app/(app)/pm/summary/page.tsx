// Задача #8: сводная таблица РП — только РП (его проекты) или админ.

import { cookies } from "next/headers";
import { Denied } from "@/components/app-shell";
import { prisma } from "@/server/db";
import { currentUser, isAdmin } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import { mondayOf } from "@/server/timesheet-service";
import { managedProjects } from "@/server/approval-service";
import { summaryWeek } from "@/server/summary-service";
import { SummaryTable } from "./summary-table";

export default async function PmSummaryPage({
  searchParams,
}: {
  searchParams: { week?: string; project?: string; status?: string };
}) {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user) return <Denied text="Сессия не найдена — войдите заново" />;

  const base = searchParams.week ? new Date(`${searchParams.week}T00:00:00Z`) : new Date();
  const monday = mondayOf(base);

  const projects = await managedProjects(prisma, user, new Date());
  if (projects.length === 0 && !isAdmin(user)) {
    return <Denied text="Вы не РП ни одного проекта" />;
  }

  const rows = await summaryWeek(prisma, user, {
    monday: monday.toISOString().slice(0, 10),
    projectId: searchParams.project ? Number(searchParams.project) : undefined,
    statusFilter: searchParams.status === "approved" ? "approved" : "all",
  });

  return (
    <SummaryTable
      monday={monday.toISOString().slice(0, 10)}
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      rows={rows}
      statusFilter={searchParams.status === "approved" ? "approved" : "all"}
    />
  );
}