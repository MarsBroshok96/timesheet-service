"use client";

// ST-02/ST-03: табель команды РП — фильтры (неделя/проект/статус),
// выбор записей, согласование и возврат (по одной и массово).

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Input, Modal, Select, Table, Tag, Typography } from "antd";
import {
  approveEntryAction,
  bulkApproveAction,
  bulkReturnAction,
  returnEntryAction,
} from "@/server/actions/approval";

const { Text } = Typography;

export interface TeamEntryRow {
  key: number;
  entryId: number;
  employee: string;
  employeeId: number;
  project: string;
  projectId: number;
  date: string;
  type: string;
  hours: number;
  comment: string | null;
  status: string;
  returnedReason: string | null;
}

const STATUS_TAGS: Record<string, { color: string; label: string }> = {
  DRAFT: { color: "default", label: "черновик" },
  PENDING: { color: "gold", label: "на согласовании" },
  APPROVED: { color: "green", label: "согласовано" },
  RETURNED: { color: "red", label: "возвращено" },
};

export function TeamTimesheet({
  monday,
  projects,
  entries,
}: {
  monday: string;
  projects: { id: number; name: string }[];
  entries: TeamEntryRow[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [returning, setReturning] = useState<number | null>(null);
  const [bulk, setBulk] = useState<null | { reason: string }>(null);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  const refresh = () => startTransition(() => router.refresh());

  const go = (params: { week?: string; project?: string; status?: string }) => {
    const q = new URLSearchParams({ week: params.week ?? monday });
    if (params.project) q.set("project", params.project);
    if (params.status) q.set("status", params.status);
    router.push(`/pm/team?${q.toString()}`);
  };

  const prevWeek = () => {
    const d = new Date(`${monday}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 7);
    go({ week: d.toISOString().slice(0, 10) });
  };
  const nextWeek = () => {
    const d = new Date(`${monday}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 7);
    go({ week: d.toISOString().slice(0, 10) });
  };

  const doApprove = async (ids: number[]) => {
    const r =
      ids.length === 1
        ? await approveEntryAction(ids[0])
        : (await bulkApproveAction(ids)).ok
          ? { ok: true as const }
          : { ok: false as const, error: "Часть записей не согласована" };
    if (r.ok) {
      setError(null);
      setSelected([]);
      refresh();
    } else {
      setError(r.error);
    }
  };

  const doReturn = async (ids: number[], why: string) => {
    if (!why.trim()) return;
    const r =
      ids.length === 1
        ? await returnEntryAction(ids[0], why)
        : (await bulkReturnAction(ids, why)).ok
          ? { ok: true as const }
          : { ok: false as const, error: "Часть записей не возвращена" };
    if (r.ok) {
      setError(null);
      setSelected([]);
      refresh();
    } else {
      setError(r.error);
    }
  };

  return (
    <>
      {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
      <div style={{ marginBottom: 16, display: "flex", gap: 12, alignItems: "center" }}>
        <Button onClick={prevWeek}>←</Button>
        <Text strong>неделя с {monday.slice(8)}.{monday.slice(5, 7)}.{monday.slice(0, 4)}</Text>
        <Button onClick={nextWeek}>→</Button>
        <Select
          placeholder="Проект"
          allowClear
          style={{ width: 240 }}
          options={projects.map((p) => ({ value: p.id, label: p.name }))}
          onChange={(v) => go({ project: v ? String(v) : undefined })}
        />
        <Select
          placeholder="Статус"
          allowClear
          style={{ width: 180 }}
          options={Object.entries(STATUS_TAGS).map(([value, t]) => ({ value, label: t.label }))}
          onChange={(v) => go({ status: v ?? undefined })}
        />
        <Button
          type="primary"
          disabled={selected.length === 0 || pending}
          onClick={() => void doApprove(selected)}
        >
          Согласовать выбранные ({selected.length})
        </Button>
        <Button
          danger
          disabled={selected.length === 0 || pending}
          onClick={() => {
            setReason("");
            setBulk({ reason: "" });
          }}
        >
          Вернуть выбранные
        </Button>
      </div>
      <Table
        rowSelection={{
          selectedRowKeys: selected,
          onChange: (keys) => setSelected(keys.map(Number)),
          getCheckboxProps: (r: TeamEntryRow) => ({ disabled: r.status !== "PENDING" }),
        }}
        dataSource={entries}
        pagination={false}
        size="small"
        columns={[
          { title: "Сотрудник", dataIndex: "employee" },
          { title: "Проект", dataIndex: "project" },
          { title: "Дата", dataIndex: "date" },
          { title: "Тип", render: (_v: unknown, r: TeamEntryRow) => (r.type === "OVERTIME" ? "переработка" : "часы") },
          { title: "Часы", dataIndex: "hours" },
          {
            title: "Комментарий",
            render: (_v: unknown, r: TeamEntryRow) => r.comment ?? "—",
          },
          {
            title: "Статус",
            render: (_v: unknown, r: TeamEntryRow) => {
              const t = STATUS_TAGS[r.status];
              return (
                <span>
                  {t && <Tag color={t.color}>{t.label}</Tag>}
                  {r.returnedReason && (
                    <Tag color="red" title={r.returnedReason}>
                      причина: {r.returnedReason}
                    </Tag>
                  )}
                </span>
              );
            },
          },
          {
            title: "",
            render: (_v: unknown, r: TeamEntryRow) =>
              r.status === "PENDING" ? (
                <>
                  <Button size="small" type="primary" onClick={() => void doApprove([r.entryId])}>
                    Согласовать
                  </Button>{" "}
                  <Button size="small" danger onClick={() => setReturning(r.entryId)}>
                    Вернуть
                  </Button>
                </>
              ) : null,
          },
        ]}
      />

      <Modal
        title="Вернуть с причиной"
        open={returning !== null}
        onCancel={() => setReturning(null)}
        okButtonProps={{ disabled: !reason.trim() }}
        onOk={async () => {
          await doReturn([returning!], reason);
          setReturning(null);
        }}
        okText="Вернуть в черновик"
        cancelText="Отменить"
      >
        <p>Причина видна сотруднику и обязательна.</p>
        <Input.TextArea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          placeholder="Причина возврата"
        />
      </Modal>

      {bulk && (
        <Modal
          title="Массовый возврат выбранных"
          open
          onCancel={() => setBulk(null)}
          okButtonProps={{ disabled: !bulk.reason.trim() }}
          onOk={async () => {
            await doReturn(selected, bulk.reason);
            setBulk(null);
          }}
          okText="Вернуть"
          cancelText="Отменить"
        >
          <p>Причина будет записана во все выбранные записи.</p>
          <Input.TextArea
            value={bulk.reason}
            onChange={(e) => setBulk({ reason: e.target.value })}
            rows={2}
            placeholder="Причина возврата"
          />
        </Modal>
      )}
    </>
  );
}