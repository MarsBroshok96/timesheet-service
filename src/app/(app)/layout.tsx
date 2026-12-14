// ST-04: раскладка залогиненной зоны — серверная проверка сессии на каждый
// запрос + меню по роли (antd — в клиентском AppShell).

import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/server/db";
import { currentUser } from "@/server/auth";
import { AppShell } from "@/components/app-shell";
import { SESSION_COOKIE } from "@/server/session-types";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user) redirect("/login");

  // Разные меню по ролям (ST-04): администратору — панель, РП — «Мои проекты»,
  // сотруднику — личный кабинет.
  const now = new Date();
  let managesProjects = false;
  if (user.role !== "SYSTEM_ADMIN" && user.employeeId !== null) {
    const parts = await prisma.projectParticipation.findMany({
      where: { employeeId: user.employeeId, roleInProject: "РП" },
    });
    managesProjects = parts.some((p) => p.validFrom <= now && (p.validTo === null || now <= p.validTo));
  }

  const items =
    user.role === "SYSTEM_ADMIN"
      ? [
          { key: "/admin/employees", label: "Сотрудники" },
          { key: "/admin/projects", label: "Проекты" },
          { key: "/admin/rates", label: "Ставки и зарплаты" },
          { key: "/admin/calendar", label: "Календарь" },
          // Приёмка п.2: админу доступны экраны РП и выгрузка из меню.
          { key: "/pm/team", label: "Табель команды" },
          { key: "/pm/summary", label: "Сводная" },
          { key: "/admin/export", label: "Выгрузка в Excel" },
        ]
      : managesProjects
        ? [
            { key: "/cabinet", label: "Личный кабинет" },
            { key: "/pm", label: "Мои проекты" },
            { key: "/pm/team", label: "Табель команды" },
            { key: "/pm/summary", label: "Сводная" },
          ]
        : [{ key: "/cabinet", label: "Личный кабинет" }];

  return (
    <AppShell login={user.login} items={items}>
      {children}
    </AppShell>
  );
}