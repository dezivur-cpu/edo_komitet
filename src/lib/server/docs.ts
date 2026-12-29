import { and, asc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { counters, departments, documents, files, history, notifications, settings, users } from "@/db/schema";
import { KINDS, type Kind, todayISO } from "@/lib/shared";
import { fail, type User } from "./api";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Doc = typeof documents.$inferSelect;

/** Условие видимости документов для пользователя (undefined — видит всё). */
export function visibility(user: User): SQL | undefined {
  if (user.role === "chairman" || user.role === "clerk") return undefined;
  const me = user.id;
  const conds: SQL[] = [
    eq(documents.authorId, me),
    eq(documents.signerId, me),
    sql`exists (select 1 from approvals a where a.document_id = ${documents.id} and a.user_id = ${me} and a.status <> 'waiting')`,
    sql`exists (select 1 from assignments s where s.document_id = ${documents.id} and (s.assignee_id = ${me} or s.author_id = ${me}))`,
    sql`exists (select 1 from acquaintances q where q.document_id = ${documents.id} and q.user_id = ${me})`,
  ];
  if (user.role === "head" && user.departmentId) conds.push(eq(documents.departmentId, user.departmentId));
  if (user.role === "deputy")
    conds.push(sql`${documents.departmentId} in (select id from departments where deputy_id = ${me})`);
  return or(...conds);
}

export async function getDoc(user: User, id: number, tx: Tx | typeof db = db, lock = false): Promise<Doc> {
  const query = tx.select().from(documents).where(and(eq(documents.id, id), visibility(user)));
  const [doc] = lock ? await query.for("update") : await query;
  if (!doc) fail("Документ не найден или нет доступа", 404);
  return doc;
}

/** Атомарная автонумерация: отдельный счётчик на каждый вид документа и год. */
export async function nextNumber(tx: Tx, kind: Kind, year = Number(todayISO().slice(0, 4))) {
  const [row] = await tx
    .insert(counters)
    .values({ kind, year, value: 1 })
    .onConflictDoUpdate({ target: [counters.kind, counters.year], set: { value: sql`${counters.value} + 1` } })
    .returning();
  const k = KINDS[kind];
  return `${k.prefix}-${String(row.value).padStart(4, "0")}${k.suffix}/${year}`;
}

export async function log(tx: Tx | typeof db, documentId: number, userId: number, action: string, details = "") {
  await tx.insert(history).values({ documentId, userId, action, details });
}

export async function notify(tx: Tx | typeof db, userIds: (number | null | undefined)[], documentId: number, text: string, except?: number) {
  const ids = [...new Set(userIds.filter((u): u is number => !!u && u !== except))];
  if (ids.length) await tx.insert(notifications).values(ids.map((userId) => ({ userId, documentId, text })));
}

export async function clerkIds(tx: Tx | typeof db) {
  return (await tx.select({ id: users.id }).from(users).where(and(eq(users.role, "clerk"), eq(users.active, true)))).map((u) => u.id);
}

/** Каноническое представление документа, которое подписывается электронной подписью. */
export async function signedPayload(tx: Tx | typeof db, doc: Doc) {
  const attached = await tx
    .select({ name: files.name, size: files.size, sha256: files.sha256 })
    .from(files)
    .where(eq(files.documentId, doc.id))
    .orderBy(asc(files.id));
  const [signer] = doc.signerId ? await tx.select().from(users).where(eq(users.id, doc.signerId)) : [];
  return Buffer.from(
    JSON.stringify(
      {
        system: "СЭД Комитета по образованию Администрации МО «Город Майкоп»",
        documentId: doc.id,
        kind: KINDS[doc.kind as Kind].one,
        title: doc.title,
        content: doc.content,
        correspondent: doc.correspondent,
        signer: signer ? `${signer.fullName}, ${signer.position}` : "",
        attachments: attached,
      },
      null,
      2,
    ),
    "utf8",
  );
}

export async function getSetting(key: string, fallback: string) {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  return row?.value ?? fallback;
}

export async function activeUsers(ids: number[]) {
  if (!ids.length) return [];
  return db.select().from(users).where(and(inArray(users.id, ids), eq(users.active, true)));
}

export async function allDepartments() {
  return db.select().from(departments).orderBy(asc(departments.id));
}
