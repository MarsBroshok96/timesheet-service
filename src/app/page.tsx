// Приёмка Д7: главная не заглушка — перекидывает на страницу входа
// (аноним) или в личный кабинет / панель администратора.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/server/db";
import { currentUser, isAdmin } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";

export default async function RootPage() {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user) redirect("/login");
  if (isAdmin(user)) redirect("/admin/employees");
  redirect("/cabinet");
}