import { eq } from "drizzle-orm";
import { db } from "@/db";
import { signatures } from "@/db/schema";
import { fail, intParam, route } from "@/lib/server/api";
import { getDoc } from "@/lib/server/docs";

export const dynamic = "force-dynamic";

export const GET = route(async (req, me, params) => {
  const [sig] = await db.select().from(signatures).where(eq(signatures.id, intParam(params.id)));
  if (!sig) fail("Подпись не найдена", 404);
  await getDoc(me, sig.documentId);
  if (new URL(req.url).searchParams.get("json")) return { signature: sig.signature, data: sig.payload };
  if (!sig.signature) fail("У демонстрационной подписи нет файла", 404);
  return new Response(new Uint8Array(Buffer.from(sig.signature.replace(/\s/g, ""), "base64")), {
    headers: { "content-type": "application/pkcs7-signature", "content-disposition": `attachment; filename="document-${sig.documentId}.json.sig"` },
  });
});
