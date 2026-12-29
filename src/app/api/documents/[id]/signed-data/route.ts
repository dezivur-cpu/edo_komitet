import { eq } from "drizzle-orm";
import { db } from "@/db";
import { signatures } from "@/db/schema";
import { intParam, route } from "@/lib/server/api";
import { getDoc, signedPayload } from "@/lib/server/docs";

export const dynamic = "force-dynamic";

/** Данные для подписания. Если документ уже подписан — возвращаются ровно те байты, что были подписаны. */
export const GET = route(async (req, me, params) => {
  const doc = await getDoc(me, intParam(params.id));
  const [sig] = await db.select().from(signatures).where(eq(signatures.documentId, doc.id));
  const data = sig ? Buffer.from(sig.payload, "base64") : await signedPayload(db, doc);
  if (new URL(req.url).searchParams.get("download"))
    return new Response(new Uint8Array(data), {
      headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="document-${doc.id}.json"` },
    });
  return { base64: data.toString("base64") };
});
