// Приёмка-3: значение ячейки при потере фокуса.
// Черновика нет — показанное (сохранённое) значение; черновик есть —
// его значение, при этом СТЁРТОЕ поле (null) — это «записи нет» (0),
// как и явный ввод нуля, а не «оставить прежнее».

export const hoursFromDraft = (
  drafts: Record<string, number | null>,
  key: string,
  savedHours: number,
): number => (key in drafts ? (drafts[key] ?? 0) : savedHours);