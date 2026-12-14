"use client";

// ST-01: таблица проектов (админ) — создание, переименование, закрытие,
// удаление (со списаниями — отказ, только закрыть).

import { useState } from "react";
import { Alert, Button, Checkbox, Form, Input, Modal, Popconfirm, Table, Tag } from "antd";
import {
  archiveProjectAction,
  createProjectAction,
  deleteProjectAction,
  renameProjectAction,
} from "@/server/actions/admin";

export interface ProjectRow {
  key: number;
  id: number;
  name: string;
  isTechnical: boolean;
  archived: boolean;
  participants: number;
  entries: number;
}

export function ProjectsTable({ rows }: { rows: ProjectRow[] }) {
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<ProjectRow | null>(null);
  const [form] = Form.useForm();
  const [renameForm] = Form.useForm();

  const check = async (r: { ok: boolean; error?: string }) => {
    if (!r.ok) setError(r.error ?? "Ошибка");
    else setError(null);
    return r.ok;
  };

  return (
    <>
      {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
      <Button type="primary" onClick={() => setCreating(true)} style={{ marginBottom: 16 }}>
        Новый проект
      </Button>
      <Table
        dataSource={rows}
        pagination={false}
        columns={[
          { title: "Название", dataIndex: "name" },
          {
            title: "Тип",
            render: (_v, r: ProjectRow) => (r.isTechnical ? <Tag color="blue">тех. проект</Tag> : "рабочий"),
          },
          {
            title: "Состояние",
            render: (_v, r: ProjectRow) =>
              r.archived ? <Tag color="red">закрыт</Tag> : <Tag color="green">действует</Tag>,
          },
          { title: "Участники", dataIndex: "participants" },
          { title: "Списаний", dataIndex: "entries" },
          {
            title: "Действия",
            render: (_v, r: ProjectRow) => (
              <>
                <Button size="small" onClick={() => setRenaming(r)}>
                  Переименовать
                </Button>{" "}
                {!r.archived && (
                  <Popconfirm
                    title="Закрыть проект?"
                    onConfirm={async () => {
                      if (await check(await archiveProjectAction(r.id))) setError(null);
                    }}
                  >
                    <Button size="small">Закрыть</Button>
                  </Popconfirm>
                )}{" "}
                <Popconfirm
                  title={r.entries > 0 ? "Есть списания — удаление невозможно" : "Удалить проект?"}
                  okButtonProps={{ disabled: r.entries > 0 }}
                  onConfirm={async () => {
                    if (await check(await deleteProjectAction(r.id))) setError(null);
                  }}
                >
                  <Button size="small" danger>
                    Удалить
                  </Button>
                </Popconfirm>
              </>
            ),
          },
        ]}
      />

      <Modal
        title="Новый проект"
        open={creating}
        onCancel={() => setCreating(false)}
        onOk={async () => {
          const v = await form.validateFields();
          if (await check(await createProjectAction({ name: v.name, isTechnical: v.isTechnical }))) {
            setCreating(false);
            form.resetFields();
          }
        }}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="Название" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="isTechnical" valuePropName="checked" initialValue={false}>
            <Checkbox>Технический проект (отпуск, больничный, простой, неполная ставка)</Checkbox>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`Переименовать: ${renaming?.name ?? ""}`}
        open={renaming !== null}
        onCancel={() => setRenaming(null)}
        onOk={async () => {
          const v = await renameForm.validateFields();
          if (await check(await renameProjectAction({ projectId: renaming!.id, name: v.name }))) {
            setRenaming(null);
          }
        }}
      >
        <Form form={renameForm} layout="vertical" key={renaming?.key ?? 0}>
          <Form.Item name="name" label="Название" initialValue={renaming?.name} rules={[{ required: true }]}>
            <Input />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}