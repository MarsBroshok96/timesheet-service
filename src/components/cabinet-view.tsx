"use client";

// Личный кабинет — клиентский вид (antd в серверных компонентах не живёт).

import { Card, Descriptions, Table, Tag, Typography } from "antd";

export function CabinetView({
  fullName,
  position,
  login,
  projects,
}: {
  fullName: string;
  position: string;
  login: string;
  projects: { key: number; name: string; role: string; isTechnical: boolean }[];
}) {
  return (
    <>
      <Card title="Личный кабинет" style={{ maxWidth: 640, marginBottom: 24 }}>
        <Descriptions column={1}>
          <Descriptions.Item label="ФИО">{fullName}</Descriptions.Item>
          <Descriptions.Item label="Должность">{position}</Descriptions.Item>
          <Descriptions.Item label="Логин">{login}</Descriptions.Item>
        </Descriptions>
      </Card>
      <Card title="Мои проекты (на сегодня)" style={{ maxWidth: 640 }}>
        <Table
          dataSource={projects}
          pagination={false}
          size="small"
          columns={[
            { title: "Проект", dataIndex: "name" },
            { title: "Роль", dataIndex: "role" },
            {
              title: "",
              render: (_v, r: { isTechnical: boolean }) =>
                r.isTechnical ? <Tag color="blue">тех.</Tag> : null,
            },
          ]}
        />
        <Typography.Paragraph type="secondary" style={{ marginTop: 12 }}>
          Табель и ввод часов — следующая итерация (задача #6).
        </Typography.Paragraph>
      </Card>
    </>
  );
}