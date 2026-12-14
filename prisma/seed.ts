// CLI-обёртка сида: npm run db:seed. Логика — prisma/seed-demo.ts (импортируется тестами).

import { PrismaClient } from "@prisma/client";
import { seedDemo } from "./seed-demo";

const prisma = new PrismaClient();

seedDemo(prisma)
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
