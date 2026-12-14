// Задача #9: GET /api/export?year=2026&month=11[&project=<id>] — файл .xlsx.
// Права: администратор (все проекты) и РП (только свои проекты) — сервис.

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { currentUser } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/session-types";
import { exportMonthXlsx, parseExportParams } from "@/server/export-service";

export async function GET(req: Request) {
  const user = await currentUser(prisma, cookies().get(SESSION_COOKIE)?.value);
  if (!user) return new NextResponse("Войдите в систему", { status: 401 });

  const url = new URL(req.url);
  const project = url.searchParams.get("project");
  const parsed = parseExportParams({
    year: url.searchParams.get("year"),
    month: url.searchParams.get("month"),
  });
  if ("error" in parsed) {
    return new NextResponse(parsed.error, { status: 400 });
  }

  const result = await exportMonthXlsx(prisma, user, {
    year: parsed.year,
    month: parsed.month,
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