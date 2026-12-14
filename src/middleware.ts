// 403 на зоне администратора по коду ответа (HTTP), до рендера страницы:
// роль вшита в подписанную сессию, middleware читает её без базы.
// Страницы /admin/* дополнительно проверяют права на сервере (эшелон 2).

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { deniedResponseHtml, verifySessionEdge } from "@/server/session-edge";
import { SESSION_COOKIE } from "@/server/session-types";

export async function middleware(req: NextRequest) {
  const payload = await verifySessionEdge(req.cookies.get(SESSION_COOKIE)?.value);
  if (payload?.role === "SYSTEM_ADMIN") return NextResponse.next();

  return new NextResponse(deniedResponseHtml(), {
    status: 403,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export const config = {
  matcher: ["/admin/:path*"],
};