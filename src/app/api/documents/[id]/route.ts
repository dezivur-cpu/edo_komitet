import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { acquaintances, approvals, assignments, documents, files, history, signatures } from "@/db/schema";
import { fail, intParam, route } from "@/lib/server/api";
import { getDoc, log, signedPayload } from "@/lib/server/docs";
import { gostDigest } from "@/lib/server/cms";
import { canEdit } from "@/lib/server/rules";
import { documentInput } from "@/lib/server/input";

export const dynamic = "force-dynamic";

export const GET = route(async (_req, me, params) => {
  const doc = await getDoc(me, intParam(params.id));
  const id = doc.id;
  const [fileRows, approvalRows, signatureRows, assignmentRows, ackRows, historyRows] = await Promise.all([
    db.select({ id: files.id, name: files.name, size: files.size, sha256: files.sha256, createdAt: files.createdAt }).from(files).where(eq(files.documentId, id)).orderBy(asc(files.id)),
    db.select().from(approvals).where(eq(approvals.documentId, id)).orderBy(asc(approvals.position)),
    db.select().from(signatures).where(eq(signatures.documentId, id)),
    db.select().from(assignments).where(eq(assignments.documentId, id)).orderBy(asc(assignments.id)),
    db.select().from(acquaintances).where(eq(acquaintances.documentId, id)),
    db.select().from(history).where(eq(history.documentId, id)).orderBy(asc(history.createdAt), asc(history.id)),
  ]);
  const current = signatureRows.length ? gostDigest(await signedPayload(db, doc)) : "";
  return {
    doc,
    canEdit: await canEdit(db, me, doc),
    files: fileRows,
    approvals: approvalRows,
    signatures: signatureRows.map(({ payload: _, signature, ...s }) => ({ ...s, hasFile: !!signature, intact: s.digest === current })),
    assignments: assignmentRows,
    acquaintances: ackRows,
    history: historyRows,
  };
});

export const PATCH = route(async (req, me, params) => {
  const { values, approverIds } = await documentInput(await req.json());
  await db.transaction(async (tx) => {
    const doc = await getDoc(me, intParam(params.id), tx, true);
    if (!(await canEdit(tx, me, doc))) fail("Редактирование на этом этапе запрещено", 403);
    await tx.update(documents).set({ ...values, updatedAt: new Date() }).where(eq(documents.id, doc.id));
    if (doc.kind !== "incoming") {
      await tx.delete(approvals).where(eq(approvals.documentId, doc.id));
      const list = approverIds.filter((u) => u !== doc.authorId);
      if (list.length) await tx.insert(approvals).values(list.map((userId, i) => ({ documentId: doc.id, userId, position: i + 1 })));
    }
    await log(tx, doc.id, me.id, "Изменена карточка");
  });
});

export const DELETE = route(async (_req, me, params) => {
  await db.transaction(async (tx) => {
    const doc = await getDoc(me, intParam(params.id), tx, true);
    if (doc.authorId !== me.id || doc.status !== "draft" || doc.regNumber) fail("Удалить можно только свой незарегистрированный проект", 403);
    await tx.delete(documents).where(eq(documents.id, doc.id));
  });
});
