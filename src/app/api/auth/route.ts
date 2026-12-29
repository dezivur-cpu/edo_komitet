import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { correspondentsList } from "@/lib/server/lists";
import { users } from "@/db/schema";
import { checkPassword, currentUser, endSession, fail, hashPassword, publicRoute, route, startSession } from "@/lib/server/api";
import { allDepartments, getSetting } from "@/lib/server/docs";
import { demoEnabled, ensureSeed } from "@/lib/server/seed";

export const dynamic = "force-dynamic";
const attempts = new Map<string, { n: number; until: number }>();

export const GET = publicRoute(async () => {
  await ensureSeed();
  const me = await currentUser();
  if (!me) return { user: null, demo: demoEnabled() };
  const directory = await db.select().from(users).orderBy(asc(users.id));
  return {
    user: { ...directory.find((u) => u.id === me.id)!, passwordHash: undefined },
    demo: demoEnabled(),
    users: directory.map(({ passwordHash: _, ...u }) => u),
    departments: await allDepartments(),
    correspondents: await correspondentsList(me),
    allowDemoSign: (await getSetting("allowDemoSign", "0")) === "1",
  };
});

export const POST = publicRoute(async (req) => {
  await ensureSeed();
  const { login, password } = await req.json();
  const key = String(login ?? "").trim().toLowerCase();
  const a = attempts.get(key);
  if (a && a.n >= 5 && a.until > Date.now()) fail("Слишком много попыток. Повторите через минуту.", 429);
  const [user] = await db.select().from(users).where(eq(users.login, key));
  if (!user || !user.active || !checkPassword(String(password ?? ""), user.passwordHash)) {
    if (attempts.size > 1000) attempts.clear();
    attempts.set(key, { n: a && a.until > Date.now() ? a.n + 1 : 1, until: Date.now() + 60_000 });
    fail("Неверный логин или пароль", 401);
  }
  attempts.delete(key);
  await startSession(user.id);
});

export const PATCH = route(async (req, me) => {
  const { oldPassword, newPassword } = await req.json();
  if (!checkPassword(String(oldPassword ?? ""), me.passwordHash)) fail("Текущий пароль указан неверно");
  if (String(newPassword ?? "").length < 8) fail("Новый пароль должен быть не короче 8 символов");
  await db.update(users).set({ passwordHash: hashPassword(String(newPassword)) }).where(eq(users.id, me.id));
});

export const DELETE = publicRoute(async () => {
  await endSession();
});
