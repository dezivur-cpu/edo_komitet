import { and, count, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { route } from "@/lib/server/api";

export const dynamic = "force-dynamic";

export const GET = route(async (_req, me) => {
  const items = await db.select().from(notifications).where(eq(notifications.userId, me.id)).orderBy(desc(notifications.id)).limit(30);
  const [{ unread }] = await db.select({ unread: count() }).from(notifications).where(and(eq(notifications.userId, me.id), eq(notifications.read, false)));
  return { items, unread };
});

export const POST = route(async (req, me) => {
  const { id } = await req.json();
  await db
    .update(notifications)
    .set({ read: true })
    .where(and(eq(notifications.userId, me.id), id ? eq(notifications.id, Number(id)) : undefined));
});
