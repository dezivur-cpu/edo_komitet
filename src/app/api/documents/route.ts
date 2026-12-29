import { and, count, desc, eq, gte, ilike, lte, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { approvals, documents, users } from "@/db/schema";
import { fail, route } from "@/lib/server/api";
import { log, nextNumber, notify, visibility } from "@/lib/server/docs";
import { documentInput } from "@/lib/server/input";
import { fmtDate, KINDS, type Kind, STATUSES, todayISO } from "@/lib/shared";

export const dynamic = "force-dynamic";

export const GET = route(async (req, me) => {
  const p = new URL(req.url).searchParams;
  const conds: (SQL | undefined)[] = [visibility(me)];
  const kind = p.get("kind");
  if (kind) conds.push(eq(documents.kind, kind));
  const status = p.get("status");
  if (status) conds.push(eq(documents.status, status));
  const dept = Number(p.get("dept"));
  if (dept) conds.push(eq(documents.departmentId, dept));
  const isDate = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
  const day = sql<string>`coalesce(${documents.regDate}, (${documents.createdAt} at time zone 'Europe/Moscow')::date)`;
  const from = isDate(p.get("from"));
  const to = isDate(p.get("to"));
  if (from) conds.push(gte(day, from));
  if (to) conds.push(lte(day, to));
  const q = p.get("q")?.trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    conds.push(or(ilike(documents.title, like), ilike(documents.regNumber, like), ilike(documents.correspondent, like), ilike(documents.externalNumber, like), ilike(documents.content, like)));
  }
  const queue = p.get("queue");
  if (queue === "sign") conds.push(eq(documents.signerId, me.id), eq(documents.status, "signing"));
  if (queue === "approve") conds.push(eq(documents.status, "approval"), sql`exists (select 1 from approvals a where a.document_id = ${documents.id} and a.user_id = ${me.id} and a.status = 'pending')`);
  if (queue === "ack") conds.push(sql`exists (select 1 from acquaintances a where a.document_id = ${documents.id} and a.user_id = ${me.id} and a.read_at is null)`);
  if (queue === "drafts") conds.push(eq(documents.authorId, me.id), sql`${documents.status} in ('draft','revision')`);
  if (queue === "register") conds.push(eq(documents.status, "signed"));
  if (queue === "control") conds.push(eq(documents.controlled, true), sql`${documents.status} not in ('executed','archived','sent')`);

  const where = and(...conds);
  const csv = p.get("format") === "csv";
  const page = Math.max(0, Number(p.get("page")) || 0);
  const rows = await db
    .select({
      id: documents.id, kind: documents.kind, status: documents.status, regNumber: documents.regNumber, regDate: documents.regDate,
      title: documents.title, correspondent: documents.correspondent, externalNumber: documents.externalNumber, priority: documents.priority,
      dueDate: documents.dueDate, controlled: documents.controlled, createdAt: documents.createdAt, author: users.fullName,
    })
    .from(documents)
    .innerJoin(users, eq(users.id, documents.authorId))
    .where(where)
    .orderBy(desc(documents.createdAt), desc(documents.id))
    .limit(csv ? 5000 : 30)
    .offset(csv ? 0 : page * 30);

  if (csv) {
    const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
    const lines = [["Вид", "Рег. номер", "Дата", "Краткое содержание", "Корреспондент", "Исх. № корреспондента", "Автор", "Срок", "Статус"]];
    for (const r of rows)
      lines.push([KINDS[r.kind as Kind].one, r.regNumber ?? "", r.regDate ? fmtDate(r.regDate) : "", r.title, r.correspondent, r.externalNumber, r.author, r.dueDate ? fmtDate(r.dueDate) : "", STATUSES[r.status].label]);
    return new Response("\uFEFF" + lines.map((l) => l.map(cell).join(";")).join("\r\n"), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="journal-${todayISO()}.csv"` },
    });
  }
  const [{ total }] = await db.select({ total: count() }).from(documents).where(where);
  return { rows, total, pageSize: 30 };
});

export const POST = route(async (req, me) => {
  const body = await req.json();
  const kind = body.kind as Kind;
  if (!Object.hasOwn(KINDS, kind)) fail("Неизвестный вид документа");
  if (me.role === "admin") fail("Администратор не создаёт документы", 403);
  if (kind === "incoming" && !["clerk", "chairman"].includes(me.role)) fail("Входящие регистрирует делопроизводитель", 403);
  const { values, approverIds } = await documentInput(body);
  if (kind === "incoming" && !values.correspondent) fail("Укажите корреспондента");
  if (kind === "incoming" && !values.signerId) fail("Укажите, кому направить на рассмотрение");

  return db.transaction(async (tx) => {
    // Отдел входящего документа выбирает делопроизводитель, остальных — отдел автора.
    const departmentId = kind === "incoming" ? Number(body.departmentId) || null : me.departmentId;
    const incoming = kind === "incoming";
    const [doc] = await tx
      .insert(documents)
      .values({
        ...values, kind, departmentId, authorId: me.id,
        status: incoming ? "registered" : "draft",
        regNumber: incoming ? await nextNumber(tx, kind) : null,
        regDate: incoming ? todayISO() : null,
      })
      .returning();
    if (!incoming && approverIds.length)
      await tx.insert(approvals).values(approverIds.filter((id) => id !== me.id).map((userId, i) => ({ documentId: doc.id, userId, position: i + 1 })));
    await log(tx, doc.id, me.id, incoming ? "Зарегистрирован" : "Создан проект", doc.regNumber ?? "");
    if (incoming) await notify(tx, [values.signerId], doc.id, `Входящий ${doc.regNumber} на рассмотрение: ${doc.title}`, me.id);
    return { id: doc.id };
  });
});
