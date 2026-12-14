import { describe, expect, it } from "vitest";
import { canTransition, isLocked } from "./statuses";

describe("статусные переходы согласования (EPIC #30, решение 7)", () => {
  it("черновик можно отправить на согласование", () => {
    expect(canTransition("DRAFT", "PENDING")).toBe(true);
  });

  it("на согласовании — согласовать или вернуть", () => {
    expect(canTransition("PENDING", "APPROVED")).toBe(true);
    expect(canTransition("PENDING", "RETURNED")).toBe(true);
    expect(canTransition("PENDING", "DRAFT")).toBe(true); // снять с согласования
  });

  it("возвращённое возвращается в черновик", () => {
    expect(canTransition("RETURNED", "DRAFT")).toBe(true);
    expect(canTransition("RETURNED", "PENDING")).toBe(false);
  });

  it("согласованная запись блокируется от изменения", () => {
    expect(isLocked("APPROVED")).toBe(true);
    expect(isLocked("DRAFT")).toBe(false);
    expect(canTransition("APPROVED", "DRAFT")).toBe(false);
    expect(canTransition("APPROVED", "RETURNED")).toBe(false);
  });
});