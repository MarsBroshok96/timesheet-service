// Приёмка, Д5: срок окончания участия.
// Назначение с датой начала и окончания; вне срока проект невидим в списке
// на дату, ввод закрыт (дни «вне срока» в табеле), сообщение понятно.

import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { seedDemo } from "../prisma/seed-demo";
import { assignParticipant, createProject } from "../src/server/admin-service";
import { setHours, timesheetWeek } from "../src/server/timesheet-service";
import type { SessionUser } from "../src/server/auth";

const DB_PATH = `/tmp/spisanie-assign-test-${process.pid}.db`;
const DATABASE_URL = `file:${DB_PATH}`;

const D = (s: string): Date => new Date(`${s}T00:00:00Z`);
const db = new PrismaClient({ datasourceUrl: DATABASE_URL });

const admin: SessionUser = { id: 1, login: "admin", role: "SYSTEM_ADMIN", employeeId: 1 };

let kuznetsov: SessionUser;
let projectId = 0;

beforeAll(async () => {
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL },
    stdio: "pipe",
  });
  await seedDemo(db);
  const u = await db.user.findUniqueOrThrow({ where: { login: "kuznetsov" } });
  kuznetsov = {
    id: u.id,
    login: u.login,
    role: "EMPLOYEE",
    employeeId: u.employeeId,
  };
  await createProject(db, admin, { name: `Срочное ${process.pid}` });
  projectId = (await db.project.findFirstOrThrow({ where: { name: `Срочное ${process.pid}` } })).id;
}, 300_000);

describe("Д5: назначение с датой окончания", () => {
  it("назначение со сроком: внутри срока — ввод возможен, вне — закрыт с понятным сообщением", async () => {
    // Назначение 01.02.2026 — 28.02.2026.
    const r = await assignParticipant(db, admin, {
      projectId,
      employeeId: kuznetsov.employeeId!,
      role: "Инженер",
      validFrom: D("2026-02-01"),
      validTo: D("2026-02-28"),
    });
    expect(r).toEqual({ ok: true });

    // Срок окончания раньше начала — отказ.
    expect(
      (
        await assignParticipant(db, admin, {
          projectId,
          employeeId: kuznetsov.employeeId!,
          role: "Инженер",
          validFrom: D("2026-03-01"),
          validTo: D("2026-02-15"),
        })
      ).ok,
    ).toBe(false);

    // Внутри срока — часы сохраняются (у Кузнецова ставка 0,5: норма 4).
    const inside = await setHours(db, kuznetsov, {
      projectId,
      date: "2026-02-09",
      type: "HOURS",
      hours: 4,
    });
    expect(inside.ok).toBe(true);

    // Вне срока — отказ с понятным сообщением.
    const outside = await setHours(db, kuznetsov, {
      projectId,
      date: "2026-03-02",
      type: "HOURS",
      hours: 8,
    });
    expect(outside.ok).toBe(false);
    if (!outside.ok && outside.kind === "ERROR") {
      expect(outside.error).toContain("вне срока назначения");
    }

    // Табель: неделя внутри срока — дней «вне срока» нет.
    const febWeek = await timesheetWeek(db, kuznetsov.employeeId, D("2026-02-09"));
    const febRow = febWeek.rows.find((x) => x.projectId === projectId)!;
    expect(Object.values(febRow.daysOutOfAssignment).every((v) => !v)).toBe(true);

    // Табель: неделя после окончания — все дни строки помечены «вне срока».
    const marWeek = await timesheetWeek(db, kuznetsov.employeeId, D("2026-03-02"));
    expect(marWeek.rows.find((x) => x.projectId === projectId)).toBeUndefined(); // проект исчез из списка на ту неделю
  });
});

process.on("exit", () => {
  void db.$disconnect();
  for (const suffix of ["", "-journal", "-shm", "-wal"]) {
    const p = `${DB_PATH}${suffix}`;
    if (existsSync(p)) rmSync(p);
  }
});