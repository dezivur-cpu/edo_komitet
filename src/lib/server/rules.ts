import { eq } from "drizzle-orm";
import { assignments } from "@/db/schema";
import { db } from "@/db";
import type { User } from "./api";
import type { Doc, Tx } from "./docs";

export async function canEdit(tx: Tx | typeof db, me: User, doc: Doc) {
  if (doc.kind === "incoming") {
    if (doc.status !== "registered" || !["clerk", "chairman"].includes(me.role)) return false;
    return !(await tx.select({ id: assignments.id }).from(assignments).where(eq(assignments.documentId, doc.id)).limit(1)).length;
  }
  return doc.authorId === me.id && ["draft", "revision"].includes(doc.status);
}
