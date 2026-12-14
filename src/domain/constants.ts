// Строковые коды полей схемы (SQLite-коннектор Prisma не поддерживает enum).
// Канон EPIC #30, схемы — prisma/schema.prisma.

export const SYSTEM_ROLES = ["SYSTEM_ADMIN", "EMPLOYEE"] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

export const CALENDAR_DAY_KINDS = [
  "WORKDAY",
  "SHORTENED",
  "WEEKEND",
  "HOLIDAY",
] as const;
export type CalendarDayKind = (typeof CALENDAR_DAY_KINDS)[number];

export const TIME_ENTRY_TYPES = ["HOURS", "OVERTIME"] as const;
export type TimeEntryType = (typeof TIME_ENTRY_TYPES)[number];

export const TIME_ENTRY_STATUSES = [
  "DRAFT",
  "PENDING",
  "APPROVED",
  "RETURNED",
] as const;
export type TimeEntryStatus = (typeof TIME_ENTRY_STATUSES)[number];