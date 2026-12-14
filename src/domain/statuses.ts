// Статусные переходы согласования списаний (EPIC #30, решение 7):
// черновик → на согласовании → согласовано / возвращено (в черновик с причиной).
// Согласованная запись блокируется от изменения.

import type { TimeEntryStatus } from "./constants";

export const transitions: Record<TimeEntryStatus, TimeEntryStatus[]> = {
  DRAFT: ["PENDING"],
  PENDING: ["APPROVED", "RETURNED", "DRAFT"],
  RETURNED: ["DRAFT"],
  APPROVED: [],
};

export const canTransition = (from: TimeEntryStatus, to: TimeEntryStatus): boolean =>
  (transitions[from] ?? []).includes(to);

/** Согласованная запись блокируется от изменения. */
export const isLocked = (status: TimeEntryStatus): boolean => status === "APPROVED";