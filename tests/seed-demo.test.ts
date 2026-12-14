// Задача #3, ST-06/ST-07: демо-сид на временной базе — состав и идемпотентность.
// Критерий приёмки: админ, один РП, три сотрудника, три проекта, четыре тех.
// проекта, две недели списаний; повторный запуск не создаёт дубли.

import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { seedDemo } from "../prisma/seed-demo";

const DB_PATH = `/tmp/spisanie-demo-test-${process.pid}.db`;
const DATABASE_URL = `file:${DB_PATH}`;

const client = () => new PrismaClient({ datasourceUrl: DATABASE_URL });

describe("демо-сид (задача #3, ST-06)", () => {
  it(
    "состав данных по критерию; повторный запуск не создаёт дубли",
    { timeout: 180_000 },
    async () => {
      execFileSync("npx", ["prisma", "migrate", "deploy"], {
        env: { ...process.env, DATABASE_URL },
        stdio: "pipe",
      });

      const db = client();
      try {
        await seedDemo(db);

        const snapshot = async () => ({
          users: await db.user.count(),
          admins: await db.user.count({ where: { role: "SYSTEM_ADMIN" } }),
          employees: await db.employee.count(),
          projects: await db.project.count(),
          techProjects: await db.project.count({ where: { isTechnical: true } }),
          workProjects: await db.project.count({ where: { isTechnical: false } }),
          participation: await db.projectParticipation.count(),
          calendarDays: await db.calendarDay.count(),
          timeEntries: await db.timeEntry.count(),
          statuses: await db.timeEntry.groupBy({ by: ["status"], _count: true }),
        });

        const after1 = await snapshot();
        expect(after1.users).toBe(5); // админ + РП + 3 сотрудника
        expect(after1.admins).toBe(1);
        expect(after1.employees).toBe(5);
        expect(after1.workProjects).toBe(3);
        expect(after1.techProjects).toBe(4);
        expect(after1.participation).toBe(4);
        expect(after1.calendarDays).toBe(365 * 3); // 2025–2027
        expect(after1.timeEntries).toBeGreaterThan(0); // две недели демо-списаний
        // Статусы разнообразны: согласованная прошлая неделя, текущая — черновики/на согласовании.
        expect(after1.statuses.length).toBeGreaterThan(1);

        // Повторный сид: все счётчики совпадают — дубли не создаются.
        await seedDemo(db);
        const after2 = await snapshot();
        expect(after2).toEqual(after1);

        // Периоды ставки уникальны на сотрудника.
        expect(await db.employeeRatePeriod.count()).toBe(5); // по одному периоду на человека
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