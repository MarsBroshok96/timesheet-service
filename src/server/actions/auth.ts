"use server";

// ST-01: вход/выход через серверные экшены Next.js — кука httpOnly.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/server/db";
import { login } from "@/server/auth";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "@/server/session";

export async function loginAction(formData: FormData) {
  const loginName = String(formData.get("login") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!loginName || !password) return { error: "Введите логин и пароль" };

  const user = await login(prisma, loginName, password);
  if (!user) return { error: "Неверный логин или пароль" };

  cookies().set(
    SESSION_COOKIE,
    signSession(user.id, user.role),
    sessionCookieOptions(),
  );
  // Переход — на клиенте (useActionState из React 19 здесь недоступен).
  return { role: user.role };
}

export async function logoutAction() {
  cookies().delete(SESSION_COOKIE);
  redirect("/login");
}