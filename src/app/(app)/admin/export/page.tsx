// Приёмка п.2: «Выгрузка в Excel» в меню администратора — выбор месяца
// и проекта, кнопка скачивания (GET /api/export).

import { cookies } from "next/headers";
import { Denied } from "@/components/app-shell";
import { prisma } from "@/server/db";
import { currentUser, isAdmin } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import { managedProjects } from "@/server/approval-service";
import { ExportForm } from "./export-form";

export default async function AdminExportPage() {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user) return <Denied text="Сессия не найдена — войдите заново" />;
  if (!isAdmin(user)) return <Denied text="Доступ только администратору" />;

  const projects = await managedProjects(prisma, user, new Date());
  const now = new Date();

  return (
    <ExportForm
      year={now.getUTCFullYear()}
      month={now.getUTCMonth() + 1}
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
    />
  );
}