"use client";

// Личный кабинет — клиентский вид (antd в серверных компонентах не живёт).

import { Card, Descriptions, Typography } from "antd";

export function CabinetView({
  fullName,
  position,
  login,
}: {
  fullName: string;
  position: string;
  login: string;
}) {
  return (
    <Card title="Личный кабинет" style={{ maxWidth: 640 }}>
      <Descriptions column={1}>
        <Descriptions.Item label="ФИО">{fullName}</Descriptions.Item>
        <Descriptions.Item label="Должность">{position}</Descriptions.Item>
        <Descriptions.Item label="Логин">{login}</Descriptions.Item>
      </Descriptions>
      <Typography.Paragraph type="secondary">
        Табель и ввод часов — следующая итерация (задача #6).
      </Typography.Paragraph>
    </Card>
  );
}