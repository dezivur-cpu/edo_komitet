import { and, eq, inArray } from "drizzle-orm";
import { users } from "@/db/schema";
import { db } from "@/db";
import { DELIVERY, PRIORITIES } from "@/lib/shared";
import { fail } from "./api";

export const str = (v: unknown, max = 500) => String(v ?? "").trim().slice(0, max);
export const dateOrNull = (v: unknown) => {
  const s = str(v, 10);
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) fail("Некорректная дата");
  return s;
};

export async function documentInput(body: Record<string, unknown>) {
  const title = str(body.title, 300);
  if (title.length < 3) fail("Укажите краткое содержание (заголовок)");
  const signerId = Number(body.signerId) || null;
  if (signerId) {
    const [s] = await db.select().from(users).where(and(eq(users.id, signerId), eq(users.active, true)));
    if (!s || !["chairman", "deputy"].includes(s.role)) fail("Подписантом / адресатом может быть только Председатель или заместитель");
  }
  const approverIds = [...new Set((Array.isArray(body.approverIds) ? body.approverIds : []).map(Number).filter(Boolean))];
  if (approverIds.length) {
    const found = await db.select({ id: users.id }).from(users).where(and(inArray(users.id, approverIds), eq(users.active, true)));
    if (found.length !== approverIds.length) fail("Некорректный список согласующих");
  }
  const priority = str(body.priority) || "normal";
  const delivery = str(body.delivery);
  return {
    approverIds,
    values: {
      title,
      content: str(body.content, 50000),
      correspondent: str(body.correspondent, 300),
      externalNumber: str(body.externalNumber, 60),
      externalDate: dateOrNull(body.externalDate),
      delivery: DELIVERY.includes(delivery) ? delivery : "",
      priority: priority in PRIORITIES ? priority : "normal",
      caseIndex: str(body.caseIndex, 20),
      signerId,
      dueDate: dateOrNull(body.dueDate),
      controlled: !!body.controlled,
    },
  };
}
