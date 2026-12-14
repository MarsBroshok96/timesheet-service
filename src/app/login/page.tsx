"use client";

// ST-01: экран входа. Верный пароль → личный кабинет/панель администратора,
// неверный — ошибка на экране.
// ВАЖНО: antd <Form> сам рендерит нативный <form> — вторая форма снаружи
// создавала вложенный <form> (невалидный HTML): кнопка улетала во внутреннюю
// форму с обычным GET-сабтом и параметрами в адресной строке. Отправка —
// только onFinish antd-формы, вызов серверного экшена (POST), без GET.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, Form, Input, Typography } from "antd";
import { loginAction } from "@/server/actions/auth";

const { Title } = Typography;

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (values: { login: string; password: string }) => {
    const fd = new FormData();
    fd.set("login", values.login ?? "");
    fd.set("password", values.password ?? "");
    startTransition(async () => {
      const result = await loginAction(fd);
      if (result && "error" in result && result.error) {
        setError(result.error); // неверный логин или пароль
        return;
      }
      setError(null);
      // Верный пароль: в личный кабинет или панель администратора.
      router.replace(
        result && "role" in result && result.role === "SYSTEM_ADMIN"
          ? "/admin/employees"
          : "/cabinet",
      );
      router.refresh();
    });
  };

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
      <Card style={{ maxWidth: 400, width: "100%" }}>
        <Title level={3}>Списание трудозатрат</Title>
        {error && (
          <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />
        )}
        <Form layout="vertical" onFinish={submit}>
          <Form.Item name="login" label="Логин" rules={[{ required: true }]}>
            <Input autoComplete="username" />
          </Form.Item>
          <Form.Item name="password" label="Пароль" rules={[{ required: true }]}>
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={pending}>
            Войти
          </Button>
        </Form>
      </Card>
    </main>
  );
}