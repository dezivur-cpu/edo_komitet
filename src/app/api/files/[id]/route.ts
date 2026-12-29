import { eq } from "drizzle-orm";
import { db } from "@/db";
import { files } from "@/db/schema";
import { fail, intParam, route } from "@/lib/server/api";
import { getDoc, log } from "@/lib/server/docs";
import { canEdit } from "@/lib/server/rules";

export const dynamic = "force-dynamic";

async function find(id: number) {
  const [file] = await db.select().from(files).where(eq(files.id, id));
  if (!file) fail("Файл не найден", 404);
  return file;
}

export const GET = route(async (_req, me, params) => {
  const file = await find(intParam(params.id));
  await getDoc(me, file.documentId);
  // Всегда как вложение: загруженный HTML не должен исполняться в контексте системы.
  return new Response(new Uint8Array(Buffer.from(file.data, "base64")), {
    headers: {
      "content-type": "application/octet-stream",
      "x-content-type-options": "nosniff",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    },
  });
});

export const DELETE = route(async (_req, me, params) => {
  const file = await find(intParam(params.id));
  await db.transaction(async (tx) => {
    const doc = await getDoc(me, file.documentId, tx, true);
    if (!(await canEdit(tx, me, doc))) fail("На этом этапе вложения менять нельзя", 403);
    await tx.delete(files).where(eq(files.id, file.id));
    await log(tx, doc.id, me.id, "Удалён файл", file.name);
  });
});
