// ST-02/ST-03: «Табель команды» РП — записи участников его проектов
// (админу — всех), фильтры по неделе, проекту и статусу, согласование
// и возврат по одной записи и массово.

import { cookies } from "next/headers";
import { Denied } from "@/components/app-shell";
import { prisma } from "@/server/db";
import { currentUser, isAdmin } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import { mondayOf } from "@/server/timesheet-service";
import { managedProjects, teamTimesheet } from "@/server/approval-service";
import { TeamTimesheet } from "./team-timesheet";

export default async function PmTeamPage({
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

  const entries = await teamTimesheet(prisma, user, {
    monday: monday.toISOString().slice(0, 10),
    projectId: searchParams.project ? Number(searchParams.project) : undefined,
    status: searchParams.status || undefined,
  });

  return (
    <TeamTimesheet
      monday={monday.toISOString().slice(0, 10)}
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      entries={entries.map((e) => ({ ...e, key: e.entryId }))}
    />
  );
}