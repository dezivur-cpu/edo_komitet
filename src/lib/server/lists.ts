import { and, ne } from "drizzle-orm";
import { db } from "@/db";
import { documents } from "@/db/schema";
import type { User } from "./api";
import { visibility } from "./docs";

/** Справочник корреспондентов формируется из доступных пользователю документов. */
export async function correspondentsList(user: User) {
  const rows = await db
    .selectDistinct({ name: documents.correspondent })
    .from(documents)
    .where(and(ne(documents.correspondent, ""), visibility(user)))
    .limit(300);
  return rows.map((r) => r.name).sort((a, b) => a.localeCompare(b, "ru"));
}
