import { createHash } from "node:crypto";
import { count, eq } from "drizzle-orm";
import { db } from "@/db";
import { files } from "@/db/schema";
import { fail, intParam, route } from "@/lib/server/api";
import { getDoc, log } from "@/lib/server/docs";
import { canEdit } from "@/lib/server/rules";

const MAX = 10 * 1024 * 1024;

export const POST = route(async (req, me, params) => {
  if (Number(req.headers.get("content-length")) > MAX + 100_000) fail("Файл больше 10 МБ", 413);
  const file = (await req.formData()).get("file");
  if (!(file instanceof File) || !file.size) fail("Файл не выбран");
  const f = file as File;
  if (f.size > MAX) fail("Файл больше 10 МБ", 413);
  const data = Buffer.from(await f.arrayBuffer());
  await db.transaction(async (tx) => {
    const doc = await getDoc(me, intParam(params.id), tx, true);
    if (!(await canEdit(tx, me, doc))) fail("На этом этапе вложения менять нельзя", 403);
    const [{ n }] = await tx.select({ n: count() }).from(files).where(eq(files.documentId, doc.id));
    if (n >= 10) fail("Не более 10 вложений");
    await tx.insert(files).values({
      documentId: doc.id, name: f.name.slice(0, 200), mime: f.type || "application/octet-stream", size: data.length,
      sha256: createHash("sha256").update(data).digest("hex"), data: data.toString("base64"), uploadedBy: me.id,
    });
    await log(tx, doc.id, me.id, "Добавлен файл", f.name.slice(0, 200));
  });
});
