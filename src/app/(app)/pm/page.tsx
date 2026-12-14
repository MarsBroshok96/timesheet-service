// ST-02: экран РП — мои проекты (где роль «РП» на дату) и участники.
// РП назначает роль участнику своего проекта; сотрудник без прав — отказ
// (страница пустая, сервис отклоняет вызовы).

import { cookies } from "next/headers";
import { Denied } from "@/components/app-shell";
import { prisma } from "@/server/db";
import { currentUser, isAdmin } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import { PmProjects } from "./pm-projects";

export default async function PmPage() {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user) return <Denied text="Сессия не найдена — войдите заново" />;

  const now = new Date();
  // Prisma не умеет «validTo null ИЛИ >= now» в одном where — фильтруем тут.
  const managedProjects = (
    await prisma.projectParticipation.findMany({
      where: { employeeId: user.employeeId ?? -1, roleInProject: "РП" },
      include: { project: true },
    })
  ).filter((p) => p.validFrom <= now && (p.validTo === null || now <= p.validTo));

  if (managedProjects.length === 0) {
    return <Denied text="Вы не РП ни одного проекта" />;
  }

  const projectIds = managedProjects.map((p) => p.projectId);
  const participations = await prisma.projectParticipation.findMany({
    where: { projectId: { in: projectIds } },
    include: { employee: true },
    orderBy: [{ projectId: "asc" }, { validFrom: "asc" }],
  });
  const employees = await prisma.employee.findMany({
    where: { active: true },
    orderBy: { id: "asc" },
  });

  const projects = managedProjects.map((p) => ({
    key: p.projectId,
    id: p.projectId,
    name: p.project.name,
    participants: participations
      .filter((x) => x.projectId === p.projectId)
      .map((x) => ({
        key: x.id,
        id: x.id,
        employeeId: x.employeeId,
        fullName: x.employee.fullName,
        role: x.roleInProject,
        from: x.validFrom.toISOString().slice(0, 10),
        to: x.validTo?.toISOString().slice(0, 10) ?? null,
      })),
  }));

  const isAdminUser = isAdmin(user);

  return (
    <PmProjects
      projects={projects}
      employees={employees.map((e) => ({ id: e.id, fullName: e.fullName }))}
      isAdmin={isAdminUser}
    />
  );
}