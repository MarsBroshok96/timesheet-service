"use client";

import { Card, Typography } from "antd";

const { Title, Paragraph } = Typography;

export default function HomePage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <Card style={{ maxWidth: 560, width: "100%" }}>
        <Title level={2}>Списание трудозатрат</Title>
        <Paragraph>
          Система списаний трудозатрат Ультиматек. Каркас приложения (задача #1):
          далее — аутентификация, табель, согласование и выгрузка.
        </Paragraph>
      </Card>
    </main>
  );
}