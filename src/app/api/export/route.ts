// Задача #9: GET /api/export?year=2026&month=11[&project=<id>] — файл .xlsx.
// Права: администратор (все проекты) и РП (только свои проекты) — сервис.

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { currentUser } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import { exportMonthXlsx } from "@/server/export-service";

export async function GET(req: Request) {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user) return new NextResponse("Войдите в систему", { status: 401 });

  const url = new URL(req.url);
  const year = Number(url.searchParams.get("year") ?? new Date().getUTCFullYear());
  const month = Number(url.searchParams.get("month") ?? new Date().getUTCMonth() + 1);
  const project = url.searchParams.get("project");
  if (!Number.isInteger(year) || month < 1 || month > 12) {
    return new NextResponse("Некорректный месяц", { status: 400 });
  }

  const result = await exportMonthXlsx(prisma, user, {
    year,
    month,
    projectId: project ? Number(project) : undefined,
  });
  if ("error" in result) return new NextResponse(result.error, { status: 403 });

  return new NextResponse(new Uint8Array(result.buffer), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${result.filename}"`,
    },
  });
}