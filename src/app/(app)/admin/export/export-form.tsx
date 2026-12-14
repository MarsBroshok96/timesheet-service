"use client";

// Приёмка п.2: форма выгрузки — месяц/год, проект (все или выбранный),
// кнопка «Скачать .xlsx» (ссылка на /api/export).

import { useState } from "react";
import { Button, Card, DatePicker, Select, Typography } from "antd";
import dayjs from "dayjs";

const { Text } = Typography;

export function ExportForm({
  year,
  month,
  projects,
}: {
  year: number;
  month: number;
  projects: { id: number; name: string }[];
}) {
  const [date, setDate] = useState(dayjs(Date.UTC(year, month - 1, 1)));
  const [project, setProject] = useState<number | undefined>(undefined);

  const href =
    `/api/export?year=${date.year()}&month=${date.month() + 1}` +
    (project ? `&project=${project}` : "");

  return (
    <Card title="Выгрузка списаний за месяц в Excel" style={{ maxWidth: 640 }}>
      <p>
        <Text type="secondary">
          Выгружаются согласованные списания. Один лист, плоская таблица: все дни
          месяца, колонка «Тип списания», разделение строк по периодам ставки и роли.
        </Text>
      </p>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <DatePicker
          picker="month"
          value={date}
          onChange={(d) => d && setDate(d)}
          allowClear={false}
        />
        <Select
          placeholder="Все мои проекты"
          allowClear
          style={{ width: 300 }}
          options={projects.map((p) => ({ value: p.id, label: p.name }))}
          onChange={(v) => setProject(v)}
        />
        <a href={href}>
          <Button type="primary">Скачать .xlsx</Button>
        </a>
      </div>
    </Card>
  );
}