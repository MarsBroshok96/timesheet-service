"use client";

// Задача #8: сводная таблица — подсветка отклонений от нормы,
// разворот строки сотрудника до проектов, переключение недели,
// фильтры по проекту и статусу.

import { Tag, Button, Select, Table, Typography } from "antd";
import { useRouter } from "next/navigation";
import type { SummaryEmployeeRow } from "@/server/summary-service";

const { Text } = Typography;

const D = (s: string) => new Date(`${s}T00:00:00Z`);

export function SummaryTable({
  monday,
  projects,
  rows,
  statusFilter,
}: {
  monday: string;
  projects: { id: number; name: string }[];
  rows: SummaryEmployeeRow[];
  statusFilter: "all" | "approved";
}) {
  const router = useRouter();

  const go = (params: { week?: string; project?: string; status?: string }) => {
    const q = new URLSearchParams({ week: params.week ?? monday });
    if (params.project) q.set("project", params.project);
    if (params.status) q.set("status", params.status);
    router.push(`/pm/summary?${q.toString()}`);
  };

  const prevWeek = () => {
    const d = D(monday);
    d.setUTCDate(d.getUTCDate() - 7);
    go({ week: d.toISOString().slice(0, 10) });
  };
  const nextWeek = () => {
    const d = D(monday);
    d.setUTCDate(d.getUTCDate() + 7);
    go({ week: d.toISOString().slice(0, 10) });
  };

  const dayColumns = rows[0]?.cells.map((c) => ({
    title: (
      <span>
        {D(c.date).toLocaleDateString("ru-RU", { weekday: "short", timeZone: "UTC" })}
        <br />
        {c.date.slice(8)}.{c.date.slice(5, 7)}
      </span>
    ),
    render: (_v: unknown, r: SummaryEmployeeRow) => {
      const cell = r.cells.find((x) => x.date === c.date)!;
      // Пустой день — точка только вне рабочих дней; на рабочем дне
      // ноль часов — отклонение «меньше нормы» и подсвечивается.
      if (cell.actual === 0 && cell.deviation === null) {
        return <Text type="secondary">·</Text>;
      }
      // Переработка в выходной — особая метка.
      if (cell.overtime) {
        return (
          <Tag color="purple" title="часы в выходной/праздничный — переработка">
            {cell.actual} п
          </Tag>
        );
      }
      // Отклонение от нормы: меньше — синяя подсветка, больше — красная.
      if (cell.deviation === "LESS") {
        return (
          <Tag color="blue" title={`норма ${cell.norm}`}>
            {cell.actual} ↓
          </Tag>
        );
      }
      if (cell.deviation === "GREATER") {
        return (
          <Tag color="red" title={`норма ${cell.norm}`}>
            {cell.actual} ↑
          </Tag>
        );
      }
      return <Text>{cell.actual}</Text>; // по норме — без выделения
    },
  })) ?? [];

  return (
    <>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, alignItems: "center" }}>
        <Button onClick={prevWeek}>←</Button>
        <Text strong>
          неделя с {monday.slice(8)}.{monday.slice(5, 7)}.{monday.slice(0, 4)}
        </Text>
        <Button onClick={nextWeek}>→</Button>
        <Select
          placeholder="Проект"
          allowClear
          style={{ width: 240 }}
          value={undefined}
          options={projects.map((p) => ({ value: p.id, label: p.name }))}
          onChange={(v) => go({ project: v ? String(v) : undefined })}
        />
        <Select
          style={{ width: 200 }}
          value={statusFilter}
          options={[
            { value: "all", label: "Все записи" },
            { value: "approved", label: "Только согласованные" },
          ]}
          onChange={(v) => go({ status: v })}
        />
        {/* Задача #9: выгрузка месяца в Excel (согласованные списания). */}
        <a href={`/api/export?year=${monday.slice(0, 4)}&month=${Number(monday.slice(5, 7))}`}>
          <Button>Выгрузить месяц в Excel</Button>
        </a>
      </div>
      <Table
        dataSource={rows}
        pagination={false}
        size="small"
        columns={[
          { title: "Сотрудник", dataIndex: "employee" },
          ...dayColumns,
          {
            title: "За неделю",
            render: (_v: unknown, r: SummaryEmployeeRow) => <Text strong>{r.weekTotal}</Text>,
          },
        ]}
        expandable={{
          // ST-03: разворот строки сотрудника — проекты и часы по дням.
          expandedRowRender: (r: SummaryEmployeeRow) => (
            <Table
              size="small"
              pagination={false}
              dataSource={r.projects.map((p) => ({ ...p, key: p.projectId }))}
              columns={[
                { title: "Проект", dataIndex: "project" },
                ...r.projects[0]?.cells.map((c) => ({
                  title: `${c.date.slice(8)}.${c.date.slice(5, 7)}`,
                  render: (_v: unknown, row: SummaryEmployeeRow["projects"][number]) =>
                    row.cells.find((x) => x.date === c.date)?.hours || "·",
                })) ?? [],
                { title: "Итого", dataIndex: "total" },
              ]}
            />
          ),
        }}
      />
    </>
  );
}