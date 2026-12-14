// Сид демонстрационных данных (US-30-7): администратор, РП, сотрудники,
// проекты, производственный календарь 2025–2027 из справочника
// (prisma/data/calendar-ru-2025-2027.json, источник isdayoff.ru),
// несколько недель списаний.
// Повторный запуск не создаёт дубли: все записи — upsert по естественному ключу.

import { PrismaClient } from "@prisma/client";
import { scryptSync, randomBytes } from "node:crypto";
import { seedCalendar } from "./seed-calendar";

const prisma = new PrismaClient();

// Демо-пароль "demo" для всех демо-пользователей. Формат: scrypt$<salt>$<hash>.
const demoHash = () => {
  const salt = randomBytes(16).toString("hex");
  return `scrypt$${salt}$${scryptSync("demo", Buffer.from(salt, "hex"), 32).toString("hex")}`;
};

const year = new Date().getUTCFullYear();
const yearStart = new Date(Date.UTC(year, 0, 1));

async function main() {
  // --- Типы оформления ---
  const employmentTypes = ["Штат", "Договор ГПХ", "Совместительство"];
  for (const title of employmentTypes) {
    await prisma.employmentType.upsert({ where: { title }, update: {}, create: { title } });
  }
  const etByTitle = Object.fromEntries(
    (await prisma.employmentType.findMany()).map((t) => [t.title, t.id]),
  );

  // --- Сотрудники и учётные записи ---
  const people = [
    { login: "admin", fullName: "Админов Админ Админович", position: "Системный администратор", role: "SYSTEM_ADMIN", type: "Штат", rate: 1000, salary: 200000 },
    { login: "pm.petrov", fullName: "Петров Пётр Петрович", position: "Руководитель проекта", role: "EMPLOYEE", type: "Штат", rate: 900, salary: 180000 },
    { login: "ivanov", fullName: "Иванов Иван Иванович", position: "Разработчик", role: "EMPLOYEE", type: "Штат", rate: 800, salary: 160000 },
    { login: "sidorova", fullName: "Сидорова Мария Сергеевна", position: "Тестировщик", role: "EMPLOYEE", type: "Договор ГПХ", rate: 700, salary: 140000 },
  ];
  for (const p of people) {
    const user = await prisma.user.findUnique({
      where: { login: p.login },
      include: { employee: true },
    });
    const employee =
      user?.employee ??
      (await prisma.employee.create({ data: { fullName: p.fullName, position: p.position } }));
    await prisma.user.upsert({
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
    await prisma.employeeEmploymentPeriod.upsert({
      where: { employeeId_validFrom: { employeeId: employee.id, validFrom: yearStart } },
      update: {},
      create: { employeeId: employee.id, employmentTypeId: etByTitle[p.type], validFrom: yearStart },
    });
    await prisma.employeeRatePeriod.upsert({
      where: { employeeId_validFrom: { employeeId: employee.id, validFrom: yearStart } },
      update: {},
      create: { employeeId: employee.id, ratePerHour: p.rate, validFrom: yearStart },
    });
    await prisma.employeeSalaryPeriod.upsert({
      where: { employeeId_validFrom: { employeeId: employee.id, validFrom: yearStart } },
      update: {},
      create: { employeeId: employee.id, monthlySalary: p.salary, validFrom: yearStart },
    });
  }

  // --- Проекты ---
  const projects = [
    { name: "Ультиматек: основная разработка", isTechnical: false },
    { name: "Ультиматек: сопровождение", isTechnical: false },
    { name: "Отпуск", isTechnical: true },
    { name: "Больничный", isTechnical: true },
    { name: "Простой", isTechnical: true },
    { name: "Неполная ставка", isTechnical: true },
  ];
  for (const p of projects) {
    await prisma.project.upsert({ where: { name: p.name }, update: {}, create: p });
  }
  const projByName = Object.fromEntries(
    (await prisma.project.findMany()).map((x) => [x.name, x.id]),
  );
  const devProjectId = projByName["Ультиматек: основная разработка"];

  // --- Участие с ролью и сроком (история) ---
  const byLogin = async (login: string) =>
    (await prisma.user.findUnique({ where: { login }, include: { employee: true } }))?.employee;
  const pm = await byLogin("pm.petrov");
  const dev = await byLogin("ivanov");
  const tester = await byLogin("sidorova");
  if (pm && dev && tester) {
    const participation = [
      { employeeId: pm.id, projectId: devProjectId, roleInProject: "РП" },
      { employeeId: dev.id, projectId: devProjectId, roleInProject: "Разработчик" },
      {
        employeeId: tester.id,
        projectId: projByName["Ультиматек: сопровождение"],
        roleInProject: "Тестировщик",
      },
    ];
    for (const x of participation) {
      await prisma.projectParticipation.upsert({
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

    // --- Несколько недель списаний (текущая неделя, только рабочие дни) ---
    const now = new Date();
    const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    for (let i = 0; i < 5; i++) {
      const date = new Date(monday.getTime() + i * 24 * 3600 * 1000);
      const day = await prisma.calendarDay.findUnique({ where: { date } });
      if (!day || day.kind === "WEEKEND" || day.kind === "HOLIDAY") continue;
      await prisma.timeEntry.upsert({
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
          hours: day.normHours * 800, // норма дня × ставка (демо)
          status: "DRAFT",
        },
      });
    }
  }

  // --- Производственный календарь 2025–2027 из справочника ---
  const calendarDays = await seedCalendar(prisma);

  console.log(
    `Сид: сотрудники=${people.length}, проекты=${projects.length}, календарь=${calendarDays} дней (2025–2027).`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());