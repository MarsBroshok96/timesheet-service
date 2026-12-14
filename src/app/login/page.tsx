"use client";

// ST-01: экран входа. Верный пароль → личный кабинет/панель администратора,
// неверный — ошибка на экране.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, Form, Input, Typography } from "antd";
import { loginAction } from "@/server/actions/auth";

const { Title } = Typography;

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await loginAction(fd);
      if (result && "error" in result && result.error) {
        setError(result.error);
        return;
      }
      setError(null);
      // Верный пароль: в личный кабинет или панель администратора.
      router.replace(result && "role" in result && result.role === "SYSTEM_ADMIN"
        ? "/admin/employees"
        : "/cabinet");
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
        {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
        <form onSubmit={submit}>
          <Form layout="vertical">
            <Form.Item label="Логин" required>
              <Input
                name="login"
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                autoComplete="username"
              />
            </Form.Item>
            <Form.Item label="Пароль" required>
              <Input.Password
                name="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </Form.Item>
            <Button type="primary" htmlType="submit" block loading={pending}>
              Войти
            </Button>
          </Form>
        </form>
      </Card>
    </main>
  );
}