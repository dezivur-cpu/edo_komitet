import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";

export type User = typeof users.$inferSelect;
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
export const fail = (message: string, status = 400): never => {
  throw new HttpError(status, message);
};

const COOKIE = "sed_session";
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 32).toString("hex")}`;
}
export function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(Buffer.from(hash, "hex"), scryptSync(password, salt, 32));
}

async function cookieOptions() {
  const https = (await headers()).get("x-forwarded-proto")?.startsWith("https") ?? false;
  // Partitioned + SameSite=None позволяет работать во встроенном окне предпросмотра по HTTPS;
  // в локальной сети по HTTP используется обычный Lax.
  return { httpOnly: true, path: "/", secure: https, sameSite: https ? ("none" as const) : ("lax" as const), partitioned: https };
}

export async function startSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 12 * 3600_000);
  await db.insert(sessions).values({ tokenHash: sha(token), userId, expiresAt });
  (await cookies()).set(COOKIE, token, { ...(await cookieOptions()), expires: expiresAt });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha(token)));
  jar.set(COOKIE, "", { ...(await cookieOptions()), maxAge: 0 });
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha(token)), gt(sessions.expiresAt, new Date()), eq(users.active, true)));
  return row?.user ?? null;
}

type Ctx = { params: Promise<Record<string, string>> };

function wrap(run: (req: Request, params: Record<string, string>) => Promise<unknown>) {
  return async (req: Request, ctx: Ctx) => {
    try {
      // Защита от CSRF: сторонний сайт не может добавить этот заголовок без разрешения CORS.
      if (req.method !== "GET" && req.headers.get("x-sed") !== "1") fail("Недопустимый запрос", 403);
      const result = await run(req, (await ctx.params) ?? {});
      return result instanceof Response ? result : Response.json(result ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
    }
  };
}

export const publicRoute = wrap;
export const route = (run: (req: Request, user: User, params: Record<string, string>) => Promise<unknown>) =>
  wrap(async (req, params) => {
    const user = await currentUser();
    if (!user) fail("Требуется вход в систему", 401);
    return run(req, user!, params);
  });

export const intParam = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0 || n > 2147483647) fail("Некорректный идентификатор", 404);
  return n;
};
