import type { ReactNode } from "react";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { ConfigProvider } from "antd";
import ruRU from "antd/locale/ru_RU";

export const metadata = {
  title: "Списание трудозатрат",
  description: "Система списаний трудозатрат Ультиматек",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body>
        <AntdRegistry>
          <ConfigProvider locale={ruRU}>{children}</ConfigProvider>
        </AntdRegistry>
      </body>
    </html>
  );
}