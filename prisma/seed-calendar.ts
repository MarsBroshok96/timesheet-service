// Сид производственного календаря из справочника
// prisma/data/calendar-ru-2025-2027.json (isdayoff.ru, см. prisma/calendar.ts).
// Идемпотентен: upsert по дате, повторный запуск не создаёт дубли.

import { PrismaClient } from "@prisma/client";
import { calendarRecords } from "./calendar";

export async function seedCalendar(db: PrismaClient): Promise<number> {
  const days = calendarRecords();
  for (const d of days) {
    await db.calendarDay.upsert({
      where: { date: d.date },
      update: { kind: d.kind, normHours: d.normHours },
      create: { date: d.date, kind: d.kind, normHours: d.normHours },
    });
  }
  return days.length;
}