// ST-04: функции «значение на дату» для периодических параметров
// (ставка, тип оформления, роль в проекте, период работы).
// Канон EPIC #30: параметры с историей хранятся периодами
// (validFrom…validTo, null validTo = действует), значение вычисляется на дату.

export interface Period<T> {
  value: T;
  validFrom: Date;
  validTo: Date | null; // null = действует
}

const covers = (p: { validFrom: Date; validTo: Date | null }, date: Date): boolean =>
  p.validFrom <= date && (p.validTo === null || date <= p.validTo);

/**
 * Значение параметра на дату: последний период, действующий на эту дату.
 * Нет действующего периода — null. До изменения — старое значение,
 * после — новое: период выбирается по validFrom, ближайший слева от даты.
 */
export const valueOnDate = <T>(periods: Period<T>[], date: Date): T | null => {
  const acting = periods.filter((p) => covers(p, date));
  if (acting.length === 0) return null;
  return acting.reduce((latest, p) => (p.validFrom > latest.validFrom ? p : latest)).value;
};

/** Ставка сотрудника на дату (доля ставки: 1 — полная), null — не задана. */
export const rateOnDate = (periods: Period<number>[], date: Date): number | null =>
  valueOnDate(periods, date);

/** Тип оформления сотрудника на дату. */
export const employmentTypeOnDate = (
  periods: Period<string>[],
  date: Date,
): string | null => valueOnDate(periods, date);

/** Роль сотрудника в проекте на дату. */
export const projectRoleOnDate = (
  periods: Period<{ projectId: number; role: string }>[],
  projectId: number,
  date: Date,
): string | null =>
  valueOnDate(
    periods.filter((p) => p.value.projectId === projectId).map((p) => ({ ...p, value: p.value.role })),
    date,
  );

/** Работает ли сотрудник на дату (период приёма/увольнения). */
export const isEmployedOnDate = (periods: Period<unknown>[], date: Date): boolean =>
  periods.some((p) => covers(p, date));