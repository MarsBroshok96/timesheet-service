"use client";

// ST-04: месяц календаря, правка дня (тип + норма). Навигация по месяцам.

import { useState } from "react";
import { Alert, Button, Form, InputNumber, Modal, Select, Table, Typography } from "antd";
import dayjs from "dayjs";
import "dayjs/locale/ru"; // Д7: русские названия месяцев и дней недели
import { useRouter } from "next/navigation";

dayjs.locale("ru");
import { updateCalendarDayAction } from "@/server/actions/admin";

const { Text } = Typography;

const KINDS = [
  { value: "WORKDAY", label: "Рабочий (8)" },
  { value: "SHORTENED", label: "Сокращённый (7)" },
  { value: "WEEKEND", label: "Выходной (0)" },
  { value: "HOLIDAY", label: "Праздничный (0)" },
];

const DEFAULT_NORM: Record<string, number> = {
  WORKDAY: 8,
  SHORTENED: 7,
  WEEKEND: 0,
  HOLIDAY: 0,
};

export interface CalendarDayRow {
  date: string;
  kind: string | null;
  normHours: number | null;
}

export function CalendarTable({
  year,
  month,
  rows,
}: {
  year: number;
  month: number;
  rows: CalendarDayRow[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<CalendarDayRow | null>(null);
  const [form] = Form.useForm();

  const prev = () => router.push(`/admin/calendar?year=${month === 1 ? year - 1 : year}&month=${month === 1 ? 12 : month - 1}`);
  const next = () => router.push(`/admin/calendar?year=${month === 12 ? year + 1 : year}&month=${month === 12 ? 1 : month + 1}`);

  return (
    <>
      {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
      <div style={{ marginBottom: 16 }}>
        <Button onClick={prev}>←</Button>{" "}
        <Text strong>
          {dayjs(`${year}-${String(month).padStart(2, "0")}-01`).format("MMMM YYYY")}
        </Text>{" "}
        <Button onClick={next}>→</Button>
      </div>
      <Table
        dataSource={rows.map((r) => ({ ...r, key: r.date }))}
        pagination={false}
        size="small"
        columns={[
          { title: "Дата", dataIndex: "date" },
          {
            title: "День недели",
            render: (_v, r: CalendarDayRow) =>
              dayjs(r.date).locale("ru").format("dd"),
          },
          {
            title: "Тип",
            render: (_v, r: CalendarDayRow) =>
              KINDS.find((k) => k.value === r.kind)?.label ?? r.kind ?? "—",
          },
          { title: "Норма, ч", dataIndex: "normHours" },
          {
            title: "",
            render: (_v, r: CalendarDayRow) => (
              <Button size="small" onClick={() => setEditing(r)}>
                Править
              </Button>
            ),
          },
        ]}
      />
      <Modal
        title={`Правка дня: ${editing?.date ?? ""}`}
        open={editing !== null}
        onCancel={() => setEditing(null)}
        onOk={async () => {
          const v = await form.validateFields();
          const r = await updateCalendarDayAction({
            date: new Date(`${editing!.date}T00:00:00Z`),
            kind: v.kind,
            normHours: v.normHours,
          });
          if (r.ok) {
            setError(null);
            setEditing(null);
          } else {
            setError(r.error);
          }
        }}
      >
        <Form
          form={form}
          layout="vertical"
          key={editing?.date ?? 0}
          initialValues={{ kind: editing?.kind ?? "WORKDAY", normHours: editing?.normHours ?? 8 }}
        >
          <Form.Item name="kind" label="Тип дня" rules={[{ required: true }]}>
            <Select
              options={KINDS}
              onChange={(kind) => form.setFieldValue("normHours", DEFAULT_NORM[kind] ?? 0)}
            />
          </Form.Item>
          <Form.Item name="normHours" label="Норма часов" rules={[{ required: true }]}>
            <InputNumber min={0} max={24} step={0.5} style={{ width: "100%" }} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}