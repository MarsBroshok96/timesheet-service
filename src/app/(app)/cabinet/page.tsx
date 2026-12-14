// Личный кабинет сотрудника (US-30-1). Табель и ввод часов — задача #6,
// здесь карточка сотрудника — без ставки и зарплаты (фильтрация полей).

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/server/db";
import { currentUser, isAdmin, serializeUser } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session";
import { CabinetView } from "@/components/cabinet-view";

export default async function CabinetPage() {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user) redirect("/login");
  if (isAdmin(user)) redirect("/admin/employees");

  const full = await prisma.user.findUnique({ where: { id: user.id }, include: { employee: true } });
  const pub = full ? serializeUser(full) : null;

  return (
    <CabinetView
      fullName={pub?.employee?.fullName ?? "—"}
      position={pub?.employee?.position ?? "—"}
      login={user.login}
    />
  );
}