import { and, asc, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { acquaintances, approvals, assignments, documents, signatures, users } from "@/db/schema";
import { fail, intParam, route, type User } from "@/lib/server/api";
import { inspectSignature, gostDigest } from "@/lib/server/cms";
import { clerkIds, type Doc, getDoc, getSetting, log, nextNumber, notify, signedPayload, type Tx } from "@/lib/server/docs";
import { dateOrNull, str } from "@/lib/server/input";
import { type Kind, shortName, todayISO } from "@/lib/shared";

const set = (tx: Tx, doc: Doc, values: Partial<Doc>) =>
  tx.update(documents).set({ ...values, updatedAt: new Date() }).where(eq(documents.id, doc.id));

/** Переход после согласования: на подпись (исходящие, приказы) или регистрация (служебные записки). */
async function afterApproval(tx: Tx, me: User, doc: Doc) {
  if (doc.kind === "internal") {
    const regNumber = await nextNumber(tx, "internal");
    await set(tx, doc, { status: "registered", regNumber, regDate: todayISO() });
    await log(tx, doc.id, me.id, "Зарегистрирован", regNumber);
    await notify(tx, [doc.signerId], doc.id, `Служебная записка ${regNumber}: ${doc.title}`, me.id);
  } else {
    await set(tx, doc, { status: "signing" });
    await notify(tx, [doc.signerId], doc.id, `Документ на подпись: ${doc.title}`);
  }
}

export const POST = route(async (req, me, params) => {
  const body = await req.json();
  const action = str(body.action, 30);
  const comment = str(body.comment, 2000);
  const allowDemo = (await getSetting("allowDemoSign", "0")) === "1";

  await db.transaction(async (tx) => {
    const doc = await getDoc(me, intParam(params.id), tx, true);
    const chain = await tx.select().from(approvals).where(eq(approvals.documentId, doc.id)).orderBy(asc(approvals.position));
    const office = me.role === "clerk" || me.role === "chairman";
    const manager = ["chairman", "deputy", "head"].includes(me.role);
    const published = ["registered", "execution", "executed", "sent"].includes(doc.status);

    switch (action) {
      case "submit": {
        if (doc.authorId !== me.id || !["draft", "revision"].includes(doc.status)) fail("Действие недоступно", 403);
        if (!doc.signerId) fail("Укажите подписанта / адресата в карточке");
        await tx.update(approvals).set({ status: "waiting", comment: "", decidedAt: null }).where(eq(approvals.documentId, doc.id));
        await tx.delete(signatures).where(eq(signatures.documentId, doc.id));
        await log(tx, doc.id, me.id, "Направлен по маршруту", comment);
        if (chain.length) {
          await tx.update(approvals).set({ status: "pending" }).where(eq(approvals.id, chain[0].id));
          await set(tx, doc, { status: "approval" });
          await notify(tx, [chain[0].userId], doc.id, `Документ на согласование: ${doc.title}`);
        } else await afterApproval(tx, me, doc);
        break;
      }
      case "approve":
      case "reject": {
        const step = chain.find((a) => a.userId === me.id && a.status === "pending");
        const signerReject = action === "reject" && doc.status === "signing" && doc.signerId === me.id;
        if (!(doc.status === "approval" && step) && !signerReject) fail("Действие недоступно", 403);
        if (action === "reject" && !comment) fail("Укажите замечания");
        if (step && doc.status === "approval")
          await tx.update(approvals).set({ status: action === "approve" ? "approved" : "rejected", comment, decidedAt: new Date() }).where(eq(approvals.id, step.id));
        await log(tx, doc.id, me.id, action === "approve" ? "Согласовано" : "Возвращено на доработку", comment);
        if (action === "reject") {
          await set(tx, doc, { status: "revision" });
          await notify(tx, [doc.authorId], doc.id, `Документ возвращён на доработку: ${doc.title}`);
        } else {
          const next = chain.find((a) => a.status === "waiting");
          if (next) {
            await tx.update(approvals).set({ status: "pending" }).where(eq(approvals.id, next.id));
            await notify(tx, [next.userId], doc.id, `Документ на согласование: ${doc.title}`);
          } else await afterApproval(tx, me, doc);
        }
        break;
      }
      case "sign": {
        if (doc.status !== "signing" || doc.signerId !== me.id || !["chairman", "deputy"].includes(me.role)) fail("Подписать может только назначенный подписант", 403);
        const payload = await signedPayload(tx, doc);
        if (body.demo) {
          if (!allowDemo) fail("Демонстрационная подпись отключена администратором", 403);
          await tx.insert(signatures).values({
            documentId: doc.id, userId: me.id, type: "demo", payload: payload.toString("base64"),
            digest: gostDigest(payload), certSubject: `CN=${me.fullName} (демо)`,
          });
        } else {
          const signature = str(body.signature, 200_000);
          const { trusted, ...info } = inspectSignature(signature, payload);
          const bound = me.certThumbprint.replace(/\s/g, "").toUpperCase();
          if (bound && bound !== info.thumbprint) fail("Использован не тот сертификат: в профиле закреплён другой отпечаток", 403);
          const surname = me.fullName.split(" ")[0].toLowerCase();
          const warning = [
            !info.certSubject.toLowerCase().includes(surname) && "ФИО в сертификате не совпадает с учётной записью",
            !trusted && "Доверие к удостоверяющему центру на сервере не проверялось",
          ].filter(Boolean).join(". ");
          await tx.insert(signatures).values({ documentId: doc.id, userId: me.id, type: "cades-bes", signature, payload: payload.toString("base64"), warning, ...info });
        }
        await set(tx, doc, { status: "signed" });
        await log(tx, doc.id, me.id, body.demo ? "Подписан (демо-подпись)" : "Подписан электронной подписью");
        await notify(tx, [doc.authorId, ...(await clerkIds(tx))], doc.id, `Подписан, ожидает регистрации: ${doc.title}`, me.id);
        break;
      }
      case "register": {
        if (!office || doc.status !== "signed") fail("Действие недоступно", 403);
        const regNumber = await nextNumber(tx, doc.kind as Kind);
        await set(tx, doc, { status: "registered", regNumber, regDate: todayISO() });
        await log(tx, doc.id, me.id, "Зарегистрирован", regNumber);
        await notify(tx, [doc.authorId, doc.signerId], doc.id, `Зарегистрирован ${regNumber}: ${doc.title}`, me.id);
        break;
      }
      case "send": {
        if (!office || doc.kind !== "outgoing" || doc.status !== "registered") fail("Действие недоступно", 403);
        await set(tx, doc, { status: "sent" });
        await log(tx, doc.id, me.id, "Отправлен адресату", [doc.correspondent, doc.delivery, comment].filter(Boolean).join(", "));
        await notify(tx, [doc.authorId], doc.id, `Отправлен ${doc.regNumber}`, me.id);
        break;
      }
      case "resolve": {
        const mine = await tx.select().from(assignments).where(and(eq(assignments.documentId, doc.id), eq(assignments.assigneeId, me.id), ne(assignments.status, "accepted")));
        if (!published || (!manager && !mine.length)) fail("Вы не можете давать поручения по этому документу", 403);
        const ids = [...new Set<number>((Array.isArray(body.assigneeIds) ? body.assigneeIds : []).map(Number))];
        const due = dateOrNull(body.dueDate);
        if (!ids.length || !due || !comment) fail("Заполните исполнителей, срок и текст поручения");
        if (due! < todayISO()) fail("Срок не может быть в прошлом");
        const people = await tx.select().from(users).where(eq(users.active, true));
        for (const id of ids) {
          const u = people.find((p) => p.id === id);
          const allowed = u && u.id !== me.id && u.role !== "admin" &&
            (me.role === "chairman" ||
              (me.role === "deputy" && u.role !== "chairman") ||
              (!!me.departmentId && u.departmentId === me.departmentId && u.role === "employee"));
          if (!allowed) fail(`Нельзя дать поручение: ${u ? shortName(u.fullName) : id}`, 403);
          await tx.insert(assignments).values({ documentId: doc.id, authorId: me.id, assigneeId: id, parentId: mine[0]?.id ?? null, text: comment, dueDate: due! });
        }
        await set(tx, doc, { status: "execution", controlled: doc.controlled || !!body.controlled, dueDate: doc.dueDate ?? due });
        await log(tx, doc.id, me.id, "Наложена резолюция", `${people.filter((p) => ids.includes(p.id)).map((p) => shortName(p.fullName)).join(", ")}: ${comment}`);
        await notify(tx, ids, doc.id, `Новое поручение: ${comment.slice(0, 120)}`);
        break;
      }
      case "ack_add": {
        if (!published || !(manager || office || doc.authorId === me.id)) fail("Действие недоступно", 403);
        const ids = [...new Set<number>((Array.isArray(body.userIds) ? body.userIds : []).map(Number).filter(Boolean))];
        if (!ids.length) fail("Выберите сотрудников");
        await tx.insert(acquaintances).values(ids.map((userId) => ({ documentId: doc.id, userId }))).onConflictDoNothing();
        await log(tx, doc.id, me.id, "Направлен на ознакомление", `${ids.length} чел.`);
        await notify(tx, ids, doc.id, `Ознакомьтесь с документом: ${doc.title}`, me.id);
        break;
      }
      case "ack": {
        const done = await tx.update(acquaintances).set({ readAt: new Date() }).where(and(eq(acquaintances.documentId, doc.id), eq(acquaintances.userId, me.id))).returning();
        if (!done.length) fail("Вы не в листе ознакомления", 403);
        await log(tx, doc.id, me.id, "Ознакомлен(а)");
        break;
      }
      case "comment": {
        if (!comment) fail("Пустой комментарий");
        await log(tx, doc.id, me.id, "Комментарий", comment);
        await notify(tx, [doc.authorId, doc.signerId], doc.id, `Комментарий от ${shortName(me.fullName)}: ${comment.slice(0, 100)}`, me.id);
        break;
      }
      case "control": {
        if (!office && me.role !== "deputy") fail("Действие недоступно", 403);
        await set(tx, doc, { controlled: !doc.controlled });
        await log(tx, doc.id, me.id, doc.controlled ? "Снят с контроля" : "Поставлен на контроль");
        break;
      }
      case "archive": {
        if (!office || !published) fail("Действие недоступно", 403);
        const open = await tx.select().from(assignments).where(and(eq(assignments.documentId, doc.id), ne(assignments.status, "accepted"))).limit(1);
        if (open.length) fail("Есть неисполненные поручения");
        await set(tx, doc, { status: "archived" });
        await log(tx, doc.id, me.id, "Списан в дело", doc.caseIndex);
        break;
      }
      default:
        fail("Неизвестное действие");
    }
  });
});
