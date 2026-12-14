"use client";

// ST-03: таблица справочника + создание, изменение, смена типа, увольнение.

import { useState } from "react";
import { Alert, Button, DatePicker, Form, Input, Modal, Popconfirm, Select, Table, Tag } from "antd";
import dayjs from "dayjs";
import {
  createEmployee,
  dismissEmployee,
  updateEmployee,
} from "@/server/actions/employees";

export interface EmployeeRow {
  key: number;
  id: number;
  fullName: string;
  position: string;
  login: string;
  active: boolean;
  hiredAt: Date | null;
  dismissedAt: Date | null;
  employmentType: string;
  employmentTypeId: number | null;
}

export interface EmploymentTypeOption {
  id: number;
  title: string;
}

const fmt = (d: Date | null) => (d ? dayjs(d).format("DD.MM.YYYY") : "—");

export function EmployeesTable({
  rows,
  types,
}: {
  rows: EmployeeRow[];
  types: EmploymentTypeOption[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<EmployeeRow | null>(null);
  const [dismiss, setDismiss] = useState<EmployeeRow | null>(null);
  const [createForm] = Form.useForm();
  const [editForm] = Form.useForm();
  const [dismissForm] = Form.useForm();

  const check = async (r: { ok: boolean; error?: string }) => {
    if (!r.ok) setError(r.error ?? "Ошибка");
    else setError(null);
    return r.ok;
  };

  return (
    <>
      {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
      <Button type="primary" onClick={() => setCreating(true)} style={{ marginBottom: 16 }}>
        Новый сотрудник
      </Button>
      <Table
        dataSource={rows}
        pagination={false}
        columns={[
          { title: "ФИО", dataIndex: "fullName" },
          { title: "Должность", dataIndex: "position" },
          { title: "Логин", dataIndex: "login" },
          { title: "Тип трудоустройства", dataIndex: "employmentType" },
          { title: "Принят", render: (_v, r: EmployeeRow) => fmt(r.hiredAt) },
          {
            title: "Уволен",
            render: (_v, r: EmployeeRow) =>
              r.active ? <Tag color="green">работает</Tag> : <Tag color="red">{fmt(r.dismissedAt)}</Tag>,
          },
          {
            title: "Действия",
            render: (_v, r: EmployeeRow) => (
              <>
                <Button
                  size="small"
                  onClick={() => {
                    editForm.resetFields(); // иначе поля хранят значения прошлого сотрудника
                    setEditing(r);
                  }}
                  disabled={!r.active}
                >
                  Изменить
                </Button>{" "}
                <Button
                  size="small"
                  danger
                  disabled={!r.active}
                  onClick={() => setDismiss(r)}
                >
                  Уволить
                </Button>
              </>
            ),
          },
        ]}
      />

      <Modal
        title="Новый сотрудник"
        open={creating}
        onCancel={() => setCreating(false)}
        onOk={async () => {
          const v = await createForm.validateFields();
          const r = await createEmployee({
            fullName: v.fullName,
            position: v.position ?? "",
            login: v.login,
            password: v.password,
            employmentTypeId: v.employmentTypeId,
            hiredAt: v.hiredAt.toDate(),
          });
          if (await check(r)) {
            setCreating(false);
            createForm.resetFields();
          }
        }}
      >
        <Form form={createForm} layout="vertical">
          <Form.Item name="fullName" label="ФИО" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="position" label="Должность">
            <Input />
          </Form.Item>
          <Form.Item name="login" label="Логин" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="password" label="Пароль" rules={[{ required: true }]}>
            <Input.Password />
          </Form.Item>
          <Form.Item name="employmentTypeId" label="Тип трудоустройства" rules={[{ required: true }]}>
            <Select
              options={types.map((t) => ({ value: t.id, label: t.title }))}
            />
          </Form.Item>
          <Form.Item name="hiredAt" label="Дата приёма" rules={[{ required: true }]}>
            <DatePicker />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`Изменить: ${editing?.fullName ?? ""}`}
        open={editing !== null}
        onCancel={() => setEditing(null)}
        onOk={async () => {
          const v = await editForm.validateFields();
          const r = await updateEmployee({
            employeeId: editing!.id,
            fullName: v.fullName,
            position: v.position,
            employmentTypeId: v.employmentTypeId,
            employmentFrom: v.employmentFrom ? v.employmentFrom.toDate() : undefined,
            password: v.password && v.password.length > 0 ? v.password : undefined,
          });
          if (await check(r)) setEditing(null);
        }}
      >
        <Form
          form={editForm}
          layout="vertical"
          initialValues={
            editing
              ? {
                  fullName: editing.fullName,
                  position: editing.position,
                  employmentTypeId: editing.employmentTypeId ?? undefined,
                }
              : undefined
          }
          key={editing?.key}
        >
          <Form.Item name="fullName" label="ФИО" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="position" label="Должность">
            <Input />
          </Form.Item>
          <Form.Item name="employmentTypeId" label="Тип трудоустройства">
            <Select options={types.map((t) => ({ value: t.id, label: t.title }))} />
          </Form.Item>
          <Form.Item
            name="password"
            label="Новый пароль"
            extra="Заполните, чтобы сменить пароль сотрудника"
          >
            <Input.Password />
          </Form.Item>
          <Form.Item
            name="employmentFrom"
            label="Новый тип действует с"
            extra="Заполните дату, чтобы сменить тип трудоустройства (история сохраняется)"
          >
            <DatePicker />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`Уволить: ${dismiss?.fullName ?? ""}`}
        open={dismiss !== null}
        onCancel={() => setDismiss(null)}
        onOk={async () => {
          const v = await dismissForm.validateFields();
          const r = await dismissEmployee({
            employeeId: dismiss!.id,
            dismissedAt: v.dismissedAt.toDate(),
          });
          if (await check(r)) setDismiss(null);
        }}
      >
        <Form form={dismissForm} layout="vertical">
          <Form.Item name="dismissedAt" label="Дата увольнения" rules={[{ required: true }]}>
            <DatePicker />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}