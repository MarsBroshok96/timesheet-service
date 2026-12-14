"use client";

// Задача #6: табель недели (клиент). Дни помечены: активный/неактивный,
// сокращённый выделен. Часы в ячейке → сохранение на сервер → суммы
// пересчитываются (router.refresh). Массовый ввод — по проекту в рабочие дни.
// В выходной — ввод только переработки с комментарием (модальное окно).
// Расхождение с нормой — предупреждение с подтверждением.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Input, InputNumber, Modal, Table, Tag, Typography } from "antd";
import { bulkFillAction, setHoursAction } from "@/server/actions/timesheet";
import { submitEntryAction, submitWeekAction } from "@/server/actions/approval";
import type { TimesheetDay } from "@/server/timesheet-service";
import { hoursFromDraft } from "@/components/cell-draft";

const { Text } = Typography;

interface Cell {
  hours: number;
  type: "HOURS" | "OVERTIME";
  status: string;
  comment: string | null;
  entryId: number | null;
  returnedReason: string | null;
}

export interface SheetRow {
  projectId: number;
  name: string;
  isTechnical: boolean;
  cells: Record<string, Cell | null>;
  weekTotal: number;
  daysOutOfAssignment: Record<string, boolean>;
}

export function CabinetTimesheet({
  monday,
  days,
  rows,
  dayTotals,
  weekGrandTotal,
}: {
  monday: string;
  days: TimesheetDay[];
  rows: SheetRow[];
  dayTotals: Record<string, number>;
  weekGrandTotal: number;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Модалка переработки (выходной день): проект + дата.
  const [overtime, setOvertime] = useState<{ projectId: number; date: string } | null>(null);
  // Модалка подтверждения расхождения.
  const [confirming, setConfirming] = useState<{
    projectId: number;
    date: string;
    hours: number;
    expected: number;
  } | null>(null);
  // Модалка массового ввода.
  const [bulk, setBulk] = useState<SheetRow | null>(null);
  // Черновики значений ячеек (Д1/Д3/Д4): управляемый ввод вместо чтения DOM
  // из onBlur — при Tab antd InputNumber ещё не вернул разобранное значение,
  // а defaultValue не обновляется при смене недели.
  const [drafts, setDrafts] = useState<Record<string, number | null>>({});
  const cellKey = (projectId: number, date: string) => `${projectId}|${date}`;
  const setDraft = (key: string, v: number | null) =>
    setDrafts((prev) => ({ ...prev, [key]: v }));
  const clearDraft = (key: string) =>
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  const clearAllDrafts = () => setDrafts({});

  const refresh = () => startTransition(() => router.refresh());

  const prevWeek = () => {
    const d = new Date(`${monday}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 7);
    clearAllDrafts(); // Д3: без чистки ячейки показывали бы черновик прошлой недели
    router.push(`/cabinet?week=${d.toISOString().slice(0, 10)}`);
  };
  const nextWeek = () => {
    const d = new Date(`${monday}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 7);
    clearAllDrafts();
    router.push(`/cabinet?week=${d.toISOString().slice(0, 10)}`);
  };

  /** Обычный ввод часов в рабочий день. */
  const saveHours = async (
    projectId: number,
    date: string,
    hours: number,
    confirmed = false,
  ) => {
    const r = await setHoursAction({ projectId, date, type: "HOURS", hours, confirmed });
    const key = cellKey(projectId, date);
    if (r.ok) {
      setError(null);
      clearDraft(key);
      refresh();
    } else if (r.kind === "CONFIRM") {
      setConfirming({ projectId, date, hours, expected: r.expectedHours });
    } else {
      setError(r.error);
      clearDraft(key); // ошибка — вернуть сохранённое значение в поле
    }
  };

  const columns = [
    {
      title: "Проект",
      dataIndex: "name",
      render: (_v: unknown, r: SheetRow) => (
        <>
          {r.name}{" "}
          {r.isTechnical ? <Tag color="blue">тех.</Tag> : null}{" "}
          {!r.isTechnical && (
            <Button
              size="small"
              onClick={() => setBulk(r)}
              title="Заполнить все рабочие дни недели"
            >
              × неделя
            </Button>
          )}
        </>
      ),
    },
    ...days.map((d) => ({
      title: (
        <span>
          {new Date(`${d.date}T00:00:00Z`).toLocaleDateString("ru-RU", {
            weekday: "short",
            timeZone: "UTC",
          })}
          <br />
          {d.date.slice(8)}.{d.date.slice(5, 7)}
          {d.shortened ? (
            <Tag color="orange" style={{ marginLeft: 4 }}>
              сокр.
            </Tag>
          ) : !d.active ? (
            <Tag style={{ marginLeft: 4 }}>вых.</Tag>
          ) : null}
        </span>
      ),
      render: (_v: unknown, r: SheetRow) => {
        const cell = r.cells[d.date];
        const locked = !!cell && (cell.status === "PENDING" || cell.status === "APPROVED");
        if (!d.editable) {
          return (
            <Text type="secondary" title={cell ? undefined : "День вне периода работы"}>
              {cell ? `${cell.hours}${cell.type === "OVERTIME" ? " п" : ""}` : "—"}
            </Text>
          );
        }
        if (!d.active) {
          // Выходной/праздничный: только переработка с комментарием.
          // В тех. проектах переработок не бывает — кнопки нет.
          if (r.isTechnical) {
            return (
              <Text type="secondary" title="Переработка в тех. проектах не фиксируется">
                {cell ? `${cell.hours}` : "—"}
              </Text>
            );
          }
          return (
            <Button
              size="small"
              disabled={locked}
              onClick={() => setOvertime({ projectId: r.projectId, date: d.date })}
              title="Переработка (с комментарием)"
            >
              {cell ? `${cell.hours} п` : "переработка"}
            </Button>
          );
        }
        const key = cellKey(r.projectId, d.date);
        const savedHours = cell?.type === "HOURS" ? cell.hours : 0;
        // Д5: вне срока назначения в проекте день закрыт для ввода.
        if (r.daysOutOfAssignment?.[d.date]) {
          return (
            <Text
              type="secondary"
              title="Вне срока назначения в проекте — ввод закрыт"
            >
              {cell ? `${cell.hours}` : "—"}
            </Text>
          );
        }
        return (
          <>
            <InputNumber
              size="small"
              min={0}
              max={24}
              step={0.5}
              value={key in drafts ? drafts[key] : cell?.type === "HOURS" ? cell.hours : null}
              disabled={locked || pending}
              onChange={(v) => setDraft(key, v)}
              onBlur={() => {
                // Д1: значение — из onChange (antd разобрал ввод),
                // не из DOM после Tab. Сохранившееся значение не трогаем.
                // Приёмка-3: СТЁРТОЕ поле (draft === null) — это «записи нет»,
                // как и ввод нуля, а не «черновика нет».
                const v = hoursFromDraft(drafts, key, savedHours);
                if (v !== savedHours) void saveHours(r.projectId, d.date, v);
              }}
              style={{ width: 64 }}
            />
            {cell && cell.status !== "DRAFT" && (
              <Tag
                color={cell.status === "PENDING" ? "gold" : cell.status === "APPROVED" ? "green" : "red"}
                title={cell.returnedReason ?? undefined}
                style={{ marginLeft: 4 }}
              >
                {cell.status === "PENDING"
                  ? "на согл."
                  : cell.status === "APPROVED"
                    ? "согл."
                    : "возврат"}
              </Tag>
            )}
            {cell?.status === "RETURNED" && cell.returnedReason && (
              // Причина возврата — на экране, не только в подсказке.
              <div style={{ fontSize: 12 }}>
                <Text type="warning">Причина: {cell.returnedReason}</Text>
              </div>
            )}
            {cell && cell.status === "DRAFT" && (
              <Button
                size="small"
                title="Отправить эту запись на согласование"
                onClick={async () => {
                  const res = await submitEntryAction(cell.entryId!);
                  if (res.ok) {
                    setError(null);
                    refresh();
                  } else {
                    setError(res.error);
                  }
                }}
              >
                ⇧
              </Button>
            )}
          </>
        );
      },
    })),
    {
      title: "За неделю",
      dataIndex: "weekTotal",
      render: (v: number) => <Text strong>{v}</Text>,
    },
  ];

  return (
    <>
      {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
      <div style={{ marginBottom: 16 }}>
        <Button onClick={prevWeek}>← Неделя</Button>{" "}
        <Text strong>
          неделя с {monday.slice(8)}.{monday.slice(5, 7)}.{monday.slice(0, 4)}
        </Text>{" "}
        <Button onClick={nextWeek}>Неделя →</Button>{" "}
        <Button
          onClick={async () => {
            const r = await submitWeekAction(monday);
            if (r.ok) {
              setError(null);
              clearAllDrafts();
              refresh();
            } else {
              setError(r.error);
            }
          }}
          title="Отправить все черновики и возвращённые записи недели на согласование"
        >
          Отправить неделю на согласование
        </Button>
      </div>
      <Table
        dataSource={rows.map((r) => ({ ...r, key: r.projectId }))}
        columns={columns}
        pagination={false}
        size="small"
      />
      <div style={{ marginTop: 12 }}>
        {days.map((d) => (
          <Tag key={d.date}>{`${d.date.slice(8)}.${d.date.slice(5, 7)}: ${dayTotals[d.date] ?? 0}`}</Tag>
        ))}
        <Text strong style={{ marginLeft: 8 }}>
          Всего за неделю: {weekGrandTotal}
        </Text>
      </div>

      {confirming && (
        <Modal
          title="Расхождение с нормой календаря"
          open
          onCancel={() => {
            // Д4: отмена — поле возвращается к сохранённому значению.
            clearDraft(cellKey(confirming.projectId, confirming.date));
            setConfirming(null);
          }}
          onOk={async () => {
            await saveHours(confirming.projectId, confirming.date, confirming.hours, true);
            setConfirming(null);
          }}
          okText="Подтвердить и сохранить"
          cancelText="Отменить"
        >
          <p>
            Часы ({confirming.hours}) не равны норме дня × ставка ({confirming.expected}).
            Сохранить?
          </p>
        </Modal>
      )}

      {overtime && (
        <OvertimeModal
          projectId={overtime.projectId}
          date={overtime.date}
          onCancel={() => setOvertime(null)}
          onSave={async (hours, comment) => {
            const r = await setHoursAction({
              projectId: overtime.projectId,
              date: overtime.date,
              type: "OVERTIME",
              hours,
              comment,
            });
            setOvertime(null);
            if (r.ok) {
              setError(null);
              refresh();
            } else {
              setError(r.kind === "ERROR" ? r.error : "Подтвердите расхождение в ячейке");
            }
          }}
        />
      )}

      {bulk && (
        <BulkModal
          project={bulk}
          monday={monday}
          onCancel={() => setBulk(null)}
          onSave={async (hours) => {
            const r = await bulkFillAction({ projectId: bulk.projectId, monday, hours });
            setBulk(null);
            if (r.ok) {
              setError(null);
              clearAllDrafts();
              refresh();
            } else {
              setError(r.error);
            }
          }}
        />
      )}
    </>
  );
}

function OvertimeModal({
  projectId: _projectId,
  date,
  onCancel,
  onSave,
}: {
  projectId: number;
  date: string;
  onCancel: () => void;
  onSave: (hours: number, comment: string) => void;
}) {
  const [hours, setHours] = useState(8);
  const [comment, setComment] = useState("");
  return (
    <Modal
      title={`Переработка за ${date} (выходной/праздничный день)`}
      open
      onCancel={onCancel}
      okButtonProps={{ disabled: !comment.trim() }}
      onOk={() => onSave(hours, comment)}
      okText="Сохранить как переработку"
      cancelText="Отменить"
    >
      <p>Комментарий с причиной обязателен (без него списание не сохраняется).</p>
      <InputNumber
        min={0.5}
        max={24}
        step={0.5}
        value={hours}
        onChange={(v) => setHours(v ?? 0)}
        style={{ marginBottom: 12 }}
      />
      <Input.TextArea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Причина переработки" rows={2} />
    </Modal>
  );
}

function BulkModal({
  project,
  monday,
  onCancel,
  onSave,
}: {
  project: SheetRow;
  monday: string;
  onCancel: () => void;
  onSave: (hours: number) => void;
}) {
  const [hours, setHours] = useState(8);
  return (
    <Modal
      title={`Массовый ввод: ${project.name} (неделя с ${monday})`}
      open
      onCancel={onCancel}
      onOk={() => onSave(hours)}
      okText="Заполнить рабочие дни"
      cancelText="Отменить"
    >
      <p>Значение будет поставлено во все РАБОЧИЕ дни недели (выходные не затрагиваются).</p>
      <InputNumber min={0} max={24} step={0.5} value={hours} onChange={(v) => setHours(v ?? 0)} />
    </Modal>
  );
}

/** Input.TextArea локально — отдельный компонент, чтобы не тащить форму. */
function InputComment({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Причина переработки"
      rows={2}
      style={{ width: "100%" }}
    />
  );
}