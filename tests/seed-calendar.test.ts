// Задача #2, ST-02: идемпотентный сид календаря 2025–2027.
// На временной SQLite-базе: накатываем миграции, гоняем сид дважды —
// повторный запуск не создаёт дубли (критерий приёмки карточки #2).

import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { seedCalendar } from "../prisma/seed-calendar";

const DB_PATH = `/tmp/spisanie-seed-test-${process.pid}.db`;
const DATABASE_URL = `file:${DB_PATH}`;

const client = () => new PrismaClient({ datasourceUrl: DATABASE_URL });

describe("сид календаря из справочника (идемпотентность)", () => {
  it(
    "заполняет 2025–2027; повторный запуск не создаёт дубли",
    { timeout: 120_000 },
    async () => {
      execFileSync("npx", ["prisma", "migrate", "deploy"], {
        env: { ...process.env, DATABASE_URL },
        stdio: "pipe",
      });

      const db = client();
      try {
        await seedCalendar(db);
        const count = async (year: number) =>
          db.calendarDay.count({
            where: {
              date: {
                gte: new Date(Date.UTC(year, 0, 1)),
                lt: new Date(Date.UTC(year + 1, 0, 1)),
              },
            },
          });

        expect(await count(2025)).toBe(365);
        expect(await count(2026)).toBe(365);
        expect(await count(2027)).toBe(365);

        // Повторный сид: ни одной новой строки.
        const before = await db.calendarDay.count();
        await seedCalendar(db);
        expect(await db.calendarDay.count()).toBe(before);

        // Дубли по дате невозможны (PK), но проверим и дублей содержимого нет:
        expect((await db.calendarDay.findMany()).length).toBe(365 * 3);
      } finally {
        await db.$disconnect();
      }
    },
  );
});

process.on("exit", () => {
  for (const suffix of ["", "-journal", "-shm", "-wal"]) {
    const p = `${DB_PATH}${suffix}`;
    if (existsSync(p)) rmSync(p);
  }
});