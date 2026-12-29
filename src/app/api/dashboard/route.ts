import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { assignments, documents, history, users } from "@/db/schema";
import { route } from "@/lib/server/api";
import { allDepartments, visibility } from "@/lib/server/docs";
import { addDays, isOverdue, KINDS, type Kind, shortName, todayISO, TZ } from "@/lib/shared";

export const dynamic = "force-dynamic";

export const GET = route(async (req, me) => {
  const days = Math.min(3650, Math.max(7, Number(new URL(req.url).searchParams.get("days")) || 365));
  const since = addDays(-days);
  const local = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);

  const docs = await db
    .select({ id: documents.id, kind: documents.kind, status: documents.status, departmentId: documents.departmentId, correspondent: documents.correspondent, createdAt: documents.createdAt, dueDate: documents.dueDate, title: documents.title, regNumber: documents.regNumber, controlled: documents.controlled, signerId: documents.signerId })
    .from(documents)
    .where(visibility(me));
  const ids = docs.map((d) => d.id);
  const tasks = ids.length ? await db.select().from(assignments).where(inArray(assignments.documentId, ids)) : [];
  const people = await db.select({ id: users.id, fullName: users.fullName, departmentId: users.departmentId }).from(users);
  const depts = await allDepartments();

  const inPeriod = docs.filter((d) => local(d.createdAt) >= since);
  const periodTasks = tasks.filter((t) => local(t.createdAt) >= since);
  const tally = <T,>(list: T[], key: (x: T) => string) =>
    list.reduce<Record<string, number>>((m, x) => ((m[key(x)] = (m[key(x)] ?? 0) + 1), m), {});

  const [y, m] = todayISO().split("-").map(Number);
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 12 + i, 1));
    const key = d.toISOString().slice(0, 7);
    const rows = docs.filter((x) => local(x.createdAt).startsWith(key));
    return {
      label: d.toLocaleDateString("ru-RU", { month: "short", timeZone: "UTC" }).replace(".", ""),
      ...(Object.fromEntries(Object.keys(KINDS).map((k) => [k, rows.filter((r) => r.kind === k).length])) as Record<Kind, number>),
    };
  });

  // «В срок»: отчёт сдан не позднее срока. «Просрочено»: сдан позже или срок прошёл без отчёта.
  const discipline = (list: typeof tasks) => {
    let onTime = 0, late = 0, open = 0;
    for (const t of list) {
      if (["done", "accepted"].includes(t.status)) {
        if (t.completedAt && local(t.completedAt) > t.dueDate) late++;
        else onTime++;
      } else if (isOverdue(t.dueDate, t.status)) late++;
      else open++;
    }
    return { tasks: list.length, onTime, late, open, rate: onTime + late ? Math.round((onTime / (onTime + late)) * 100) : null };
  };

  const deptOf = new Map(people.map((p) => [p.id, p.departmentId]));
  const byDepartment = depts.map((d) => ({
    id: d.id,
    name: d.name,
    short: d.short,
    docs: inPeriod.filter((x) => x.departmentId === d.id).length,
    ...discipline(periodTasks.filter((t) => deptOf.get(t.assigneeId) === d.id)),
  }));
  const executors = people
    .map((p) => ({ name: shortName(p.fullName), ...discipline(periodTasks.filter((t) => t.assigneeId === p.id)) }))
    .filter((p) => p.tasks)
    .sort((a, b) => b.tasks - a.tasks)
    .slice(0, 8);

  const myTasks = tasks.filter((t) => t.assigneeId === me.id && !["accepted", "done"].includes(t.status));
  const count = async (cond: string) => {
    const r = await db.$client.query(
      cond === "approve"
        ? "select count(*)::int n from approvals a join documents d on d.id = a.document_id where a.user_id = $1 and a.status = 'pending' and d.status = 'approval'"
        : "select count(*)::int n from acquaintances where user_id = $1 and read_at is null",
      [me.id],
    );
    return r.rows[0].n as number;
  };

  const activity = ids.length
    ? await db
        .select({ id: history.id, documentId: history.documentId, action: history.action, createdAt: history.createdAt, user: users.fullName, title: documents.title })
        .from(history)
        .innerJoin(users, eq(users.id, history.userId))
        .innerJoin(documents, eq(documents.id, history.documentId))
        .where(visibility(me))
        .orderBy(desc(history.createdAt), desc(history.id))
        .limit(8)
    : [];

  return {
    kpi: {
      total: inPeriod.length,
      incoming: inPeriod.filter((d) => d.kind === "incoming").length,
      outgoing: inPeriod.filter((d) => d.kind === "outgoing").length,
      inWork: docs.filter((d) => ["approval", "signing", "execution"].includes(d.status)).length,
      overdue: tasks.filter((t) => isOverdue(t.dueDate, t.status)).length,
      controlled: docs.filter((d) => d.controlled && !["executed", "archived", "sent"].includes(d.status)).length,
      ...discipline(periodTasks),
    },
    queue: {
      sign: docs.filter((d) => d.status === "signing" && d.signerId === me.id).length,
      approve: await count("approve"),
      tasks: myTasks.length,
      check: tasks.filter((t) => t.authorId === me.id && t.status === "done").length,
      ack: await count("ack"),
      register: ["clerk", "chairman"].includes(me.role) ? docs.filter((d) => d.status === "signed").length : 0,
    },
    months,
    byStatus: tally(inPeriod, (d) => d.status),
    byKind: tally(inPeriod, (d) => d.kind),
    byDepartment,
    executors,
    correspondents: Object.entries(tally(inPeriod.filter((d) => d.correspondent), (d) => d.correspondent)).sort((a, b) => b[1] - a[1]).slice(0, 6),
    deadlines: tasks
      .filter((t) => !["accepted", "done"].includes(t.status) && (t.assigneeId === me.id || t.authorId === me.id || ["chairman", "clerk", "deputy"].includes(me.role)))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 200)
      .map((t) => ({ id: t.id, documentId: t.documentId, text: t.text, dueDate: t.dueDate, status: t.status, who: shortName(people.find((p) => p.id === t.assigneeId)!.fullName), title: docs.find((d) => d.id === t.documentId)!.title })),
    activity,
  };
});
