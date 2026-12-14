"use client";

// ST-03: ставки и зарплаты — история периодов + добавление периода с датой
// начала (пересечения запрещены в сервисе).

import { useState } from "react";
import { Alert, Button, DatePicker, Form, InputNumber, Modal, Select, Table, Typography } from "antd";
import dayjs from "dayjs";
import { addRatePeriodAction, addSalaryPeriodAction } from "@/server/actions/admin";

const { Text } = Typography;

export interface RateRow {
  key: number;
  id: number;
  fullName: string;
  position: string;
  ratePeriods: { from: string; to: string | null; rate: number }[];
  salaryPeriods: { from: string; to: string | null; salary: number }[];
}

export function RatesTable({ rows }: { rows: RateRow[] }) {
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<null | { employee: RateRow; kind: "rate" | "salary" }>(null);
  const [form] = Form.useForm();

  const columns = [
    { title: "ФИО", dataIndex: "fullName" },
    { title: "Должность", dataIndex: "position" },
    {
      title: "Ставка (доля)",
      render: (_v: unknown, r: RateRow) =>
        r.ratePeriods.map((p, i) => (
          <Text key={i}>
            {p.from}–{p.to ?? "н.вр."}: {p.rate}
            {i < r.ratePeriods.length - 1 ? "; " : ""}
          </Text>
        )),
    },
    {
      title: "Зарплата, руб.",
      render: (_v: unknown, r: RateRow) =>
        r.salaryPeriods.map((p, i) => (
          <Text key={i}>
            {p.from}–{p.to ?? "н.вр."}: {p.salary}
            {i < r.salaryPeriods.length - 1 ? "; " : ""}
          </Text>
        )),
    },
    {
      title: "Действия",
      render: (_v: unknown, r: RateRow) => (
        <>
          <Button
            size="small"
            onClick={() => setModal({ employee: r, kind: "rate" })}
          >
            Ставка
          </Button>{" "}
          <Button
            size="small"
            onClick={() => setModal({ employee: r, kind: "salary" })}
          >
            Зарплата
          </Button>
        </>
      ),
    },
  ];

  return (
    <>
      {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
      <Table dataSource={rows} columns={columns} pagination={false} />
      <Modal
        title={
          (modal?.kind === "rate" ? "Новая ставка: " : "Новая зарплата: ") +
          (modal?.employee.fullName ?? "")
        }
        open={modal !== null}
        onCancel={() => setModal(null)}
        onOk={async () => {
          const v = await form.validateFields();
          const r =
            modal?.kind === "rate"
              ? await addRatePeriodAction({
                  employeeId: modal!.employee.id,
                  rate: v.value,
                  validFrom: v.validFrom.toDate(),
                })
              : await addSalaryPeriodAction({
                  employeeId: modal!.employee.id,
                  monthlySalary: v.value,
                  validFrom: v.validFrom.toDate(),
                });
          if (r.ok) {
            setError(null);
            setModal(null);
            form.resetFields();
          } else {
            setError(r.error);
          }
        }}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="value"
            label={modal?.kind === "rate" ? "Доля ставки (0,5 / 1)" : "Зарплата, руб."}
            rules={[{ required: true }]}
          >
            <InputNumber min={0.1} step={modal?.kind === "rate" ? 0.25 : 1000} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="validFrom" label="Действует с" rules={[{ required: true }]}>
            <DatePicker defaultValue={dayjs()} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}