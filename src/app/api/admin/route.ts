import { eq } from "drizzle-orm";
import { db } from "@/db";
import { departments, sessions, settings, users } from "@/db/schema";
import { fail, hashPassword, route } from "@/lib/server/api";
import { str } from "@/lib/server/input";
import { ROLES } from "@/lib/shared";

export const POST = route(async (req, me) => {
  if (me.role !== "admin") fail("Доступно только администратору", 403);
  const b = await req.json();
  if (b.action === "settings") {
    const value = b.allowDemoSign ? "1" : "0";
    await db.insert(settings).values({ key: "allowDemoSign", value }).onConflictDoUpdate({ target: settings.key, set: { value } });
    return;
  }
  if (b.action === "curator") {
    await db.update(departments).set({ deputyId: Number(b.deputyId) || null }).where(eq(departments.id, Number(b.departmentId)));
    return;
  }
  const id = Number(b.id) || 0;
  const password = String(b.password ?? "");
  if (password && password.length < 8) fail("Пароль — не менее 8 символов");
  const values = {
    login: str(b.login, 50).toLowerCase(),
    fullName: str(b.fullName, 150),
    position: str(b.position, 150),
    role: str(b.role, 20),
    departmentId: Number(b.departmentId) || null,
    email: str(b.email, 100),
    phone: str(b.phone, 50),
    certThumbprint: str(b.certThumbprint, 80).replace(/\s/g, "").toUpperCase(),
    active: b.active !== false,
  };
  if (!/^[a-z0-9._-]{3,}$/.test(values.login)) fail("Логин: латиница и цифры, от 3 символов");
  if (!values.fullName || !values.position || !Object.hasOwn(ROLES, values.role)) fail("Заполните ФИО, должность и роль");
  if (id === me.id && (!values.active || values.role !== "admin")) fail("Нельзя лишить прав самого себя");
  const clash = await db.select().from(users).where(eq(users.login, values.login));
  if (clash.some((u) => u.id !== id)) fail("Такой логин уже занят");
  if (id) {
    await db.update(users).set({ ...values, ...(password ? { passwordHash: hashPassword(password) } : {}) }).where(eq(users.id, id));
    if (password || !values.active) await db.delete(sessions).where(eq(sessions.userId, id));
  } else {
    if (!password) fail("Задайте пароль");
    await db.insert(users).values({ ...values, passwordHash: hashPassword(password) });
  }
});
