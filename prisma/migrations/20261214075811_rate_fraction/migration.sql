/*
  Warnings:

  - You are about to drop the column `ratePerHour` on the `EmployeeRatePeriod` table. All the data in the column will be lost.
  - Added the required column `rate` to the `EmployeeRatePeriod` table without a default value. This is not possible if the table is not empty.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_EmployeeRatePeriod" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "employeeId" INTEGER NOT NULL,
    "rate" REAL NOT NULL,
    "validFrom" DATETIME NOT NULL,
    "validTo" DATETIME,
    CONSTRAINT "EmployeeRatePeriod_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_EmployeeRatePeriod" ("employeeId", "id", "validFrom", "validTo") SELECT "employeeId", "id", "validFrom", "validTo" FROM "EmployeeRatePeriod";
DROP TABLE "EmployeeRatePeriod";
ALTER TABLE "new_EmployeeRatePeriod" RENAME TO "EmployeeRatePeriod";
CREATE UNIQUE INDEX "EmployeeRatePeriod_employeeId_validFrom_key" ON "EmployeeRatePeriod"("employeeId", "validFrom");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
