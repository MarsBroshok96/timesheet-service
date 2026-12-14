"use client";

// ST-04: раскладка приложения. antd v5 в Next 14 — только в клиентских
// компонентах (в RSC сборщик барел-оптимизации ломает импорты antd).

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Layout, Menu, Typography } from "antd";
import { logoutAction } from "@/server/actions/auth";

const { Header, Content } = Layout;

export function AppShell({
  login,
  items,
  children,
}: {
  login: string;
  items: { key: string; label: string }[];
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <Layout style={{ minHeight: "100vh" }}>
      <Header style={{ display: "flex", alignItems: "center", gap: 24 }}>
        <Typography.Text strong style={{ color: "#fff", fontSize: 16 }}>
          Списание трудозатрат
        </Typography.Text>
        <Menu
          theme="dark"
          mode="horizontal"
          items={items}
          style={{ flex: 1, minWidth: 200 }}
          selectable
          onClick={(e) => router.push(e.key)}
        />
        <Typography.Text style={{ color: "#fff", marginRight: 12 }}>
          {login}
        </Typography.Text>
        <form action={logoutAction}>
          <button
            type="submit"
            style={{ color: "#fff", background: "transparent", border: "none", cursor: "pointer" }}
          >
            Выйти
          </button>
        </form>
      </Header>
      <Content style={{ padding: 24 }}>{children}</Content>
    </Layout>
  );
}

/** Отказ в доступе (403) — без antd, чтобы жить в серверной части. */
export function Denied({ text }: { text: string }) {
  return (
    <main style={{ padding: 64, textAlign: "center" }}>
      <h1 style={{ fontSize: 72, margin: 0 }}>403</h1>
      <p style={{ fontSize: 18 }}>{text}</p>
    </main>
  );
}