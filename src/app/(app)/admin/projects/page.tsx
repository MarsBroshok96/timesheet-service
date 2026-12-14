// ST-01: проекты — список, создание, переименование, закрытие, удаление
// (со списаниями — отказ). Зона /admin/* за middleware (403).

import { cookies } from "next/headers";
import { Denied } from "@/components/app-shell";
import { prisma } from "@/server/db";
import { currentUser, isAdmin } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import { ProjectsTable } from "./projects-table";

export default async function AdminProjectsPage() {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user || !isAdmin(user)) return <Denied text="Доступ только администратору" />;

  const projects = await prisma.project.findMany({
    include: { participations: true, timeEntries: true },
    orderBy: { id: "asc" },
  });
  const rows = projects.map((p) => ({
    key: p.id,
    id: p.id,
    name: p.name,
    isTechnical: p.isTechnical,
    archived: p.archived,
    participants: p.participations.filter((x) => x.validTo === null).length,
    entries: p.timeEntries.length,
  }));

  return <ProjectsTable rows={rows} />;
}