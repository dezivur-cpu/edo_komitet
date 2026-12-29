import { and, asc, eq, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { assignments, documents } from "@/db/schema";
import { fail, route } from "@/lib/server/api";
import { log, notify } from "@/lib/server/docs";
import { str } from "@/lib/server/input";

export const dynamic = "force-dynamic";

export const GET = route(async (req, me) => {
  const scope = new URL(req.url).searchParams.get("scope");
  const who =
    scope === "issued" ? eq(assignments.authorId, me.id)
    : scope === "all" ? or(eq(assignments.assigneeId, me.id), eq(assignments.authorId, me.id))
    : eq(assignments.assigneeId, me.id);
  const rows = await db
    .select({ a: assignments, title: documents.title, regNumber: documents.regNumber, kind: documents.kind })
    .from(assignments)
    .innerJoin(documents, eq(documents.id, assignments.documentId))
    .where(who)
    .orderBy(sql`${assignments.status} = 'accepted'`, asc(assignments.dueDate))
    .limit(300);
  return { rows: rows.map((r) => ({ ...r.a, title: r.title, regNumber: r.regNumber, kind: r.kind })) };
});

export const POST = route(async (req, me) => {
  const body = await req.json();
  const action = str(body.action, 20);
  const report = str(body.report, 2000);
  await db.transaction(async (tx) => {
    const [found] = await tx.select().from(assignments).where(eq(assignments.id, Number(body.id) || 0));
    if (!found) fail("Поручение не найдено", 404);
    // Блокируем документ, чтобы параллельное исполнение поручений не потеряло смену статуса.
    await tx.select().from(documents).where(eq(documents.id, found.documentId)).for("update");
    const [a] = await tx.select().from(assignments).where(eq(assignments.id, found.id));
    const isAssignee = a.assigneeId === me.id;
    const isAuthor = a.authorId === me.id || me.role === "chairman";
    const update = (values: Partial<typeof a>) => tx.update(assignments).set(values).where(eq(assignments.id, a.id));

    if (action === "start" && isAssignee && ["new", "returned"].includes(a.status)) {
      await update({ status: "in_progress" });
      await log(tx, a.documentId, me.id, "Поручение принято в работу", a.text);
    } else if (action === "report" && isAssignee && ["new", "in_progress", "returned"].includes(a.status)) {
      if (!report) fail("Напишите отчёт об исполнении");
      await update({ status: "done", report, completedAt: new Date() });
      await log(tx, a.documentId, me.id, "Отчёт об исполнении", report);
      await notify(tx, [a.authorId], a.documentId, `Отчёт по поручению на проверку: ${report.slice(0, 100)}`, me.id);
    } else if (action === "accept" && isAuthor && a.status === "done") {
      await update({ status: "accepted" });
      await log(tx, a.documentId, me.id, "Исполнение принято", a.text);
      await notify(tx, [a.assigneeId], a.documentId, "Ваше исполнение поручения принято", me.id);
      const open = await tx.select().from(assignments).where(and(eq(assignments.documentId, a.documentId), ne(assignments.status, "accepted"))).limit(1);
      if (!open.length)
        await tx.update(documents).set({ status: "executed", updatedAt: new Date() }).where(and(eq(documents.id, a.documentId), eq(documents.status, "execution")));
    } else if (action === "return" && isAuthor && a.status === "done") {
      if (!report) fail("Укажите причину возврата");
      await update({ status: "returned", completedAt: null });
      await log(tx, a.documentId, me.id, "Поручение возвращено на доработку", report);
      await notify(tx, [a.assigneeId], a.documentId, `Поручение возвращено: ${report.slice(0, 100)}`, me.id);
    } else fail("Действие недоступно", 403);
  });
});
