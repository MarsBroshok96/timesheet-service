// ST-04: раскладка залогиненной зоны — серверная проверка сессии на каждый
// запрос + меню по роли (antd — в клиентском AppShell).

import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/server/db";
import { currentUser } from "@/server/auth";
import { AppShell } from "@/components/app-shell";
import { SESSION_COOKIE } from "@/server/session";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user) redirect("/login");

  // Разные меню: администратору — справочник, сотруднику — личный кабинет.
  const items =
    user.role === "SYSTEM_ADMIN" ? [{ key: "/admin/employees", label: "Сотрудники" }] : [];

  return (
    <AppShell login={user.login} items={items}>
      {children}
    </AppShell>
  );
}