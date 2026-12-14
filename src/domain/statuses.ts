// ST-03: статусные переходы согласования списаний.
// EPIC #30, решение 7: черновик → на согласовании → согласовано / возвращено.
// Возвращённая запись — черновик с причиной возврата (редактируется и снова на согласование).
// Согласованная запись блокируется от изменения.
// Кто и когда согласовал/вернул — фиксируется (decidedBy/decidedAt, причина возврата).

import type { TimeEntryStatus } from "./constants";

export const transitions: Record<TimeEntryStatus, TimeEntryStatus[]> = {
  DRAFT: ["PENDING"],
  PENDING: ["APPROVED", "RETURNED", "DRAFT"], // DRAFT — снятие с согласования автором
  RETURNED: ["PENDING"], // правки внесены, снова на согласование
  APPROVED: [], // блокируется от изменения
};

export const canTransition = (from: TimeEntryStatus, to: TimeEntryStatus): boolean =>
  (transitions[from] ?? []).includes(to);

/** Согласованная запись блокируется от изменения. */
export const isLocked = (status: TimeEntryStatus): boolean => status === "APPROVED";

/**
 * Редактируемые статусы: черновик и возвращённая (черновик с причиной).
 * «На согласовании» и «согласовано» не редактируются (критерий приёмки 3).
 */
export const canEdit = (status: TimeEntryStatus): boolean =>
  status === "DRAFT" || status === "RETURNED";

export type ApprovalAction = "SUBMIT" | "WITHDRAW" | "APPROVE" | "RETURN";

export interface Decision {
  byUserId: number;
  at: Date;
  reason?: string; // причина обязательна для RETURN
}

/** Целевой статус действия; null — действие недоступно из этого статуса. */
export const targetStatus = (
  status: TimeEntryStatus,
  action: ApprovalAction,
): TimeEntryStatus | null => {
  const map: Record<ApprovalAction, TimeEntryStatus> = {
    SUBMIT: "PENDING",
    WITHDRAW: "DRAFT",
    APPROVE: "APPROVED",
    RETURN: "RETURNED",
  };
  const target = map[action];
  return canTransition(status, target) ? target : null;
};

export const applyDecision = (
  status: TimeEntryStatus,
  action: ApprovalAction,
  decision: Decision,
): { status: TimeEntryStatus; decidedAt: Date; decidedByUserId: number; returnedReason: string | null } | null => {
  if (action === "RETURN" && (!decision.reason || decision.reason.trim() === "")) return null;
  const target = targetStatus(status, action);
  if (target === null) return null;
  return {
    status: target,
    decidedAt: decision.at,
    decidedByUserId: decision.byUserId,
    returnedReason: action === "RETURN" ? decision.reason! : null,
  };
};