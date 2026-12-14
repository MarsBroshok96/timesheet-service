// Сид демонстрационных данных (US-30-7, задача #3 ST-06):
// администратор, один РП, три сотрудника, три проекта, четыре тех. проекта,
// две недели списаний, производственный календарь 2025–2027 из справочника
// (prisma/data/calendar-ru-2025-2027.json, источник isdayoff.ru).
// Повторный запуск не создаёт дубли: все записи — upsert по естественному ключу.
// Демо-пароль всех демо-пользователей: "demo".

import { PrismaClient } from "@prisma/client";
import { scryptSync, randomBytes } from "node:crypto";
import { seedCalendar } from "./seed-calendar";

// Формат хэша: scrypt$<salt>$<hash>.
const demoHash = () => {
  const salt = randomBytes(16).toString("hex");
  return `scrypt$${salt}$${scryptSync("demo", Buffer.from(salt, "hex"), 32).toString("hex")}`;
};

const year = new Date().getUTCFullYear();
const yearStart = new Date(Date.UTC(year, 0, 1));

export async function seedDemo(db: PrismaClient) {
  // --- Типы оформления ---
  const employmentTypes = ["Штат", "Договор ГПХ", "Совместительство"];
  for (const title of employmentTypes) {
    await db.employmentType.upsert({ where: { title }, update: {}, create: { title } });
  }
  const etByTitle = Object.fromEntries(
    (await db.employmentType.findMany()).map((t) => [t.title, t.id]),
  );


  // --- Люди: 1 админ, 1 РП, 3 сотрудника. Ставка — доля ставки (1 — полная). ---
  const people = [
    { login: "admin", fullName: "Админов Админ Админович", position: "Системный администратор", role: "SYSTEM_ADMIN", type: "Штат", rate: 1, salary: 200000 },
    { login: "pm.petrov", fullName: "Петров Пётр Петрович", position: "Руководитель проекта", role: "EMPLOYEE", type: "Штат", rate: 1, salary: 180000 },
    { login: "ivanov", fullName: "Иванов Иван Иванович", position: "Разработчик", role: "EMPLOYEE", type: "Штат", rate: 1, salary: 160000 },
    { login: "sidorova", fullName: "Сидорова Мария Сергеевна", position: "Тестировщик", role: "EMPLOYEE", type: "Договор ГПХ", rate: 1, salary: 140000 },
    { login: "kuznetsov", fullName: "Кузнецов Артём Олегович", position: "Аналитик", role: "EMPLOYEE", type: "Совместительство", rate: 0.5, salary: 120000 },
  ];
  for (const p of people) {
    const user = await db.user.findUnique({
      where: { login: p.login },
      include: { employee: true },
    });
    const employee =
      user?.employee ??
      (await db.employee.create({ data: { fullName: p.fullName, position: p.position } }));
    await db.user.upsert({
      where: { login: p.login },
      update: { employeeId: employee.id },
      create: {
        login: p.login,
        passwordHash: demoHash(),
        role: p.role,
        employeeId: employee.id,
      },
    });
    // История параметров — периоды с начала года.
    await db.employeeEmploymentPeriod.upsert({
      where: { employeeId_validFrom: { employeeId: employee.id, validFrom: yearStart } },
      update: {},
      create: { employeeId: employee.id, employmentTypeId: etByTitle[p.type], validFrom: yearStart },
    });
    await db.employeeRatePeriod.upsert({
      where: { employeeId_validFrom: { employeeId: employee.id, validFrom: yearStart } },
      update: {},
      create: { employeeId: employee.id, rate: p.rate, validFrom: yearStart },
    });
    await db.employeeSalaryPeriod.upsert({
      where: { employeeId_validFrom: { employeeId: employee.id, validFrom: yearStart } },
      update: {},
      create: { employeeId: employee.id, monthlySalary: p.salary, validFrom: yearStart },
    });
  }

  // --- Проекты: 3 рабочих + 4 тех. ---
  const projects = [
    { name: "Ультиматек: основная разработка", isTechnical: false },
    { name: "Ультиматек: сопровождение", isTechnical: false },
    { name: "Ультиматек: аналитика", isTechnical: false },
    { name: "Отпуск", isTechnical: true },
    { name: "Больничный", isTechnical: true },
    { name: "Простой", isTechnical: true },
    { name: "Неполная ставка", isTechnical: true },
  ];
  for (const p of projects) {
    await db.project.upsert({ where: { name: p.name }, update: {}, create: p });
  }
  const projByName = Object.fromEntries(
    (await db.project.findMany()).map((x) => [x.name, x.id]),
  );

  // --- Участие с ролью и сроком (история) ---
  const byLogin = async (login: string) =>
    (await db.user.findUnique({ where: { login }, include: { employee: true } }))?.employee;
  const pm = await byLogin("pm.petrov");
  const dev = await byLogin("ivanov");
  const tester = await byLogin("sidorova");
  const analyst = await byLogin("kuznetsov");

  // --- Производственный календарь 2025–2027 из справочника ---
  // (до демо-списаний: норма дня нужна демо-записям)
  const calendarDays = await seedCalendar(db);

  if (pm && dev && tester && analyst) {
    const devProjectId = projByName["Ультиматек: основная разработка"];
    const supProjectId = projByName["Ультиматек: сопровождение"];
    const anaProjectId = projByName["Ультиматек: аналитика"];
    const participation = [
      { employeeId: pm.id, projectId: devProjectId, roleInProject: "РП" },
      { employeeId: dev.id, projectId: devProjectId, roleInProject: "Разработчик" },
      { employeeId: tester.id, projectId: supProjectId, roleInProject: "Тестировщик" },
      { employeeId: analyst.id, projectId: anaProjectId, roleInProject: "Аналитик" },
    ];
    for (const x of participation) {
      await db.projectParticipation.upsert({
        where: {
          employeeId_projectId_validFrom: {
            employeeId: x.employeeId,
            projectId: x.projectId,
            validFrom: yearStart,
          },
        },
        update: {},
        create: { ...x, validFrom: yearStart },
      });
    }

    // --- Две недели списаний (прошлая и текущая), только рабочие дни ---
    // (календарь уже посее: норма дня нужна демо-записям)
    const rateOf = async (employeeId: number) =>
      (
        await db.employeeRatePeriod.findFirst({
          where: { employeeId, validTo: null },
          orderBy: { validFrom: "desc" },
        })
      )?.rate ?? 0;
    const devRate = await rateOf(dev.id);
    const testerRate = await rateOf(tester.id);

    const now = new Date();
    const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    for (let w = -1; w <= 0; w++) {
      for (let i = 0; i < 5; i++) {
        const date = new Date(monday.getTime() + (w * 7 + i) * 24 * 3600 * 1000);
        const day = await db.calendarDay.findUnique({ where: { date } });
        if (!day || day.kind === "WEEKEND" || day.kind === "HOLIDAY") continue;

        await db.timeEntry.upsert({
          where: {
            employeeId_projectId_date_type: {
              employeeId: dev.id,
              projectId: devProjectId,
              date,
              type: "HOURS",
            },
          },
          update: {},
          create: {
            employeeId: dev.id,
            projectId: devProjectId,
            date,
            type: "HOURS",
            hours: day.normHours * devRate, // норма дня × ставка
            status: w === -1 ? "APPROVED" : "DRAFT", // прошлая неделя согласована
            decidedAt: w === -1 ? new Date() : null,
            decidedByUserId: w === -1 ? pm.id : null,
          },
        });
        await db.timeEntry.upsert({
          where: {
            employeeId_projectId_date_type: {
              employeeId: tester.id,
              projectId: supProjectId,
              date,
              type: "HOURS",
            },
          },
          update: {},
          create: {
            employeeId: tester.id,
            projectId: supProjectId,
            date,
            type: "HOURS",
            hours: day.normHours * testerRate,
            status: w === -1 ? "PENDING" : "DRAFT",
            decidedAt: null,
          },
        });
      }
    }
  }

  console.log(
    `Сид: люди=${people.length} (1 админ, 1 РП, 3 сотрудника), проекты=${projects.length} (3 рабочих, 4 тех.), календарь=${calendarDays} дней (2025–2027). Пароль всех демо-пользователей: demo.`,
  );
}

