import { describe, expect, it } from "vitest";
import { applyDecision, canEdit, canTransition, isLocked } from "./statuses";

describe("статусные переходы согласования (EPIC #30, решение 7)", () => {
  const at = new Date("2026-12-14T10:00:00Z");
  const decision = { byUserId: 2, at };

  it("черновик можно отправить на согласование", () => {
    expect(canTransition("DRAFT", "PENDING")).toBe(true);
    expect(applyDecision("DRAFT", "SUBMIT", decision)).toEqual({
      status: "PENDING",
      decidedAt: at,
      decidedByUserId: 2,
      returnedReason: null,
    });
  });

  it("на согласовании: согласовать, вернуть или снять", () => {
    expect(applyDecision("PENDING", "APPROVE", decision)!.status).toBe("APPROVED");
    expect(applyDecision("PENDING", "WITHDRAW", decision)!.status).toBe("DRAFT");
  });

  it("согласованная запись блокируется: ни правок, ни переходов (критерий 3)", () => {
    expect(isLocked("APPROVED")).toBe(true);
    expect(canEdit("APPROVED")).toBe(false);
    expect(applyDecision("APPROVED", "SUBMIT", decision)).toBeNull();
    expect(applyDecision("APPROVED", "RETURN", decision)).toBeNull();
    expect(canTransition("APPROVED", "PENDING")).toBe(false);
  });

  it("на согласовании не редактируется (критерий 3)", () => {
    expect(canEdit("PENDING")).toBe(false);
    // снять с согласования может только переход WITHDRAW, не правка
    expect(canTransition("PENDING", "DRAFT")).toBe(true);
  });

  it("возврат с причиной: статус «возвращено», причина сохранена (критерий 4)", () => {
    const returned = applyDecision("PENDING", "RETURN", { ...decision, reason: "превышена норма" });
    expect(returned).toEqual({
      status: "RETURNED",
      decidedAt: at,
      decidedByUserId: 2,
      returnedReason: "превышена норма",
    });
    // возвращённая запись — черновик с причиной: редактируется и снова на согласование
    expect(canEdit("RETURNED")).toBe(true);
    expect(applyDecision("RETURNED", "SUBMIT", decision)!.status).toBe("PENDING");
  });

  it("возврат без причины отклоняется", () => {
    expect(applyDecision("PENDING", "RETURN", decision)).toBeNull();
  });

  it("недоступные действия дают null", () => {
    expect(applyDecision("DRAFT", "APPROVE", decision)).toBeNull();
    expect(applyDecision("DRAFT", "RETURN", { ...decision, reason: "x" })).toBeNull();
  });
});