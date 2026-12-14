"use client";

// ST-02: проекты РП — назначение участника с ролью и сроком,
// изменение роли (история: старый период закрывается).

import { useState } from "react";
import { Alert, Button, DatePicker, Form, Input, Modal, Select, Table, Tag } from "antd";
import {
  assignParticipantAction,
  changeParticipantRoleAction,
} from "@/server/actions/admin";

export interface PmParticipant {
  key: number;
  id: number;
  employeeId: number;
  fullName: string;
  role: string;
  from: string;
  to: string | null;
}

export interface PmProject {
  key: number;
  id: number;
  name: string;
  participants: PmParticipant[];
}

export function PmProjects({
  projects,
  employees,
  isAdmin,
}: {
  projects: PmProject[];
  employees: { id: number; fullName: string }[];
  isAdmin: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<PmProject | null>(null);
  const [changing, setChanging] = useState<PmParticipant | null>(null);
  const [form] = Form.useForm();
  const [roleForm] = Form.useForm();

  const check = async (r: { ok: boolean; error?: string }) => {
    if (!r.ok) setError(r.error ?? "Ошибка");
    else setError(null);
    return r.ok;
  };

  return (
    <>
      {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
      {projects.map((p) => (
        <div key={p.key} style={{ marginBottom: 24 }}>
          <h3>{p.name}</h3>
          <Button
            type="primary"
            size="small"
            style={{ marginBottom: 8 }}
            onClick={() => setAssigning(p)}
          >
            Назначить участника
          </Button>
          <Table
            dataSource={p.participants}
            pagination={false}
            size="small"
            columns={[
              { title: "Сотрудник", dataIndex: "fullName" },
              { title: "Роль", dataIndex: "role" },
              { title: "С", dataIndex: "from" },
              {
                title: "По",
                render: (_v, r: PmParticipant) => r.to ?? <Tag color="green">действует</Tag>,
              },
              {
                title: "",
                render: (_v, r: PmParticipant) => (
                  <Button
                    size="small"
                    disabled={r.to !== null}
                    onClick={() => setChanging(r)}
                  >
                    Сменить роль
                  </Button>
                ),
              },
            ]}
          />
        </div>
      ))}

      <Modal
        title={`Назначить участника: ${assigning?.name ?? ""}`}
        open={assigning !== null}
        onCancel={() => setAssigning(null)}
        onOk={async () => {
          const v = await form.validateFields();
          if (
            await check(
              await assignParticipantAction({
                projectId: assigning!.id,
                employeeId: v.employeeId,
                role: v.role,
                validFrom: v.validFrom.toDate(),
                validTo: v.validTo ? v.validTo.toDate() : null,
              }),
            )
          ) {
            setAssigning(null);
            form.resetFields();
          }
        }}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="employeeId" label="Сотрудник" rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              options={employees.map((e) => ({ value: e.id, label: e.fullName }))}
            />
          </Form.Item>
          <Form.Item name="role" label="Роль в проекте" rules={[{ required: true }]}>
            <Input placeholder="Разработчик / Тестировщик / РП" />
          </Form.Item>
          <Form.Item name="validFrom" label="Срок с" rules={[{ required: true }]}>
            <DatePicker />
          </Form.Item>
          <Form.Item name="validTo" label="Срок по (необязательно)">
            <DatePicker />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`Новая роль: ${changing?.fullName ?? ""}`}
        open={changing !== null}
        onCancel={() => setChanging(null)}
        onOk={async () => {
          const v = await roleForm.validateFields();
          if (
            await check(
              await changeParticipantRoleAction({
                participationId: changing!.id,
                role: v.role,
                validFrom: v.validFrom.toDate(),
                validTo: v.validTo ? v.validTo.toDate() : null,
              }),
            )
          ) {
            setChanging(null);
            roleForm.resetFields();
          }
        }}
      >
        <Form form={roleForm} layout="vertical">
          <Form.Item name="role" label="Роль" rules={[{ required: true }]}>
            <Input placeholder={changing?.role} />
          </Form.Item>
          <Form.Item name="validFrom" label="Действует с" rules={[{ required: true }]}>
            <DatePicker />
          </Form.Item>
          <Form.Item name="validTo" label="Срок по (необязательно)">
            <DatePicker />
          </Form.Item>
        </Form>
      </Modal>
      {isAdmin && (
        <p style={{ color: "#999" }}>
          Вы администратор: управление участниками доступно во всех проектах.
        </p>
      )}
    </>
  );
}